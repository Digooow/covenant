import { ConfigService } from '@nestjs/config';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { KafkaService } from '../../infra/kafka.service';
import type {
  ClaimedOutboxEvent,
  OutboxEventRepository,
} from './outbox-event.repository';
import { OutboxWriteSignal } from '../../infra/outbox-write.signal';
import { OutboxRelayService } from './outbox-relay.service';

describe('OutboxRelayService atomic lease & DLQ handling', () => {
  const configMock = {
    get: jest.fn(() => 'test'),
  } as unknown as ConfigService<ApiEnvConfig, true>;

  it('publishes claimed rows, marks published on success, and releases lease on non-exhausted failure', async () => {
    const claimedRows: ClaimedOutboxEvent[] = [
      {
        id: 'ev-1',
        aggregateId: 'agg-1',
        eventType: 'covenant.world.events.v1',
        payload: {
          eventId: 'ev-1',
          traceId: '0123456789abcdef0123456789abcdef',
        },
        retryCount: 0,
      },
      {
        id: 'ev-2',
        aggregateId: 'agg-2',
        eventType: 'covenant.notifications.email.v1',
        payload: { version: 1, ciphertext: 'v1:abc' },
        retryCount: 1,
      },
    ];

    const claimPendingBatch = jest.fn().mockResolvedValue(claimedRows);
    const markBatchPublished = jest.fn().mockResolvedValue(undefined);
    const recordDeliveryFailure = jest.fn().mockResolvedValue(undefined);
    const repositoryMock = {
      claimPendingBatch,
      markBatchPublished,
      recordDeliveryFailure,
    } as unknown as OutboxEventRepository;

    const publish = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Kafka broker busy'));
    const publishDlq = jest.fn().mockResolvedValue(undefined);
    const kafkaMock = { publish, publishDlq } as unknown as KafkaService;

    const relay = new OutboxRelayService(
      repositoryMock,
      kafkaMock,
      configMock,
      new StructuredLoggerService(),
      new OutboxWriteSignal(),
    );

    const processed = await relay.processPendingBatch();

    expect(processed).toBe(2);
    expect(claimPendingBatch).toHaveBeenCalledWith(25, 60);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(markBatchPublished).toHaveBeenCalledWith(['ev-1']);
    expect(recordDeliveryFailure).toHaveBeenCalledWith({
      id: 'ev-2',
      retryCount: 2,
      lastError: 'Kafka broker busy',
      exhausted: false,
    });
    expect(publishDlq).not.toHaveBeenCalled();
  });

  it('marks row FAILED and publishes to DLQ when MAX_OUTBOX_RETRIES is exhausted', async () => {
    const traceId = 'abcdef0123456789abcdef0123456789';
    const exhaustedRow: ClaimedOutboxEvent[] = [
      {
        id: 'ev-3',
        aggregateId: 'agg-3',
        eventType: 'covenant.world.events.v1',
        payload: {
          eventId: 'ev-3',
          traceId,
          email: 'player@covenant.local',
          otpCode: '123456',
        },
        retryCount: 4,
      },
    ];

    const claimPendingBatch = jest.fn().mockResolvedValue(exhaustedRow);
    const markBatchPublished = jest.fn().mockResolvedValue(undefined);
    const recordDeliveryFailure = jest.fn().mockResolvedValue(undefined);
    const repositoryMock = {
      claimPendingBatch,
      markBatchPublished,
      recordDeliveryFailure,
    } as unknown as OutboxEventRepository;

    const publish = jest.fn().mockRejectedValue(new Error('Permanent outage'));
    const publishDlq = jest.fn().mockResolvedValue(undefined);
    const kafkaMock = { publish, publishDlq } as unknown as KafkaService;

    const relay = new OutboxRelayService(
      repositoryMock,
      kafkaMock,
      configMock,
      new StructuredLoggerService(),
      new OutboxWriteSignal(),
    );

    const processed = await relay.processPendingBatch();

    expect(processed).toBe(1);
    expect(markBatchPublished).not.toHaveBeenCalled();
    expect(recordDeliveryFailure).toHaveBeenCalledWith({
      id: 'ev-3',
      retryCount: 5,
      lastError: 'Permanent outage',
      exhausted: true,
    });
    expect(publishDlq).toHaveBeenCalledWith(
      'covenant.world.events.v1',
      JSON.stringify({
        eventId: 'ev-3',
        traceId,
        email: '[REDACTED_EMAIL]',
        otpCode: '[REDACTED]',
      }),
      'Outbox retries exhausted (5): Permanent outage',
      traceId,
    );
  });

  it('wakes a sleeping relay immediately when an outbox row is written', async () => {
    jest.useFakeTimers();
    try {
      const claimPendingBatch = jest.fn().mockResolvedValue([]);
      const repositoryMock = {
        claimPendingBatch,
        hasPendingEvents: jest.fn().mockResolvedValue(false),
      } as unknown as OutboxEventRepository;
      const prodConfig = {
        get: jest.fn(() => 'production'),
      } as unknown as ConfigService<ApiEnvConfig, true>;
      const relay = new OutboxRelayService(
        repositoryMock,
        {} as KafkaService,
        prodConfig,
        new StructuredLoggerService(),
        new OutboxWriteSignal(),
      );
      jest.setSystemTime(Date.now() + 120_000);
      relay.onModuleInit();
      await jest.advanceTimersByTimeAsync(100);
      expect(claimPendingBatch).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1_000);
      expect(claimPendingBatch).toHaveBeenCalledTimes(1);

      relay.markActivity();
      await jest.advanceTimersByTimeAsync(100);
      expect(claimPendingBatch).toHaveBeenCalledTimes(2);

      await relay.onModuleDestroy();
    } finally {
      jest.useRealTimers();
    }
  });
  it('stops polling once idle and resumes only when an outbox write is signalled', async () => {
    jest.useFakeTimers();
    try {
      const claimPendingBatch = jest.fn().mockResolvedValue([]);
      const writes = new OutboxWriteSignal();
      const relay = new OutboxRelayService(
        {
          claimPendingBatch,
          hasPendingEvents: jest.fn().mockResolvedValue(false),
        } as unknown as OutboxEventRepository,
        {} as KafkaService,
        {
          get: jest.fn(() => 'production'),
        } as unknown as ConfigService<ApiEnvConfig, true>,
        new StructuredLoggerService(),
        writes,
      );
      jest.setSystemTime(Date.now() + 120_000);
      relay.onModuleInit();
      await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
      const callsWhenDormant = claimPendingBatch.mock.calls.length;

      await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(claimPendingBatch).toHaveBeenCalledTimes(callsWhenDormant);

      writes.notify();
      await jest.advanceTimersByTimeAsync(100);
      expect(claimPendingBatch).toHaveBeenCalledTimes(callsWhenDormant + 1);

      await relay.onModuleDestroy();
      writes.notify();
      await jest.advanceTimersByTimeAsync(1_000);
      expect(claimPendingBatch).toHaveBeenCalledTimes(callsWhenDormant + 1);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    { pending: false, label: 'sleeps right after an empty boot probe' },
    { pending: true, label: 'keeps backing off while rows wait for a retry' },
  ])('$label', async ({ pending }) => {
    jest.useFakeTimers();
    try {
      const claimPendingBatch = jest.fn().mockResolvedValue([]);
      const hasPendingEvents = jest.fn().mockResolvedValue(pending);
      const relay = new OutboxRelayService(
        {
          claimPendingBatch,
          hasPendingEvents,
        } as unknown as OutboxEventRepository,
        {} as KafkaService,
        {
          get: jest.fn(() => 'production'),
        } as unknown as ConfigService<ApiEnvConfig, true>,
        new StructuredLoggerService(),
        new OutboxWriteSignal(),
      );
      relay.onModuleInit();
      await jest.advanceTimersByTimeAsync(60 * 60 * 1000);

      expect(hasPendingEvents).toHaveBeenCalledTimes(1);
      expect(claimPendingBatch.mock.calls.length > 1).toBe(pending);
      await relay.onModuleDestroy();
    } finally {
      jest.useRealTimers();
    }
  });
});
