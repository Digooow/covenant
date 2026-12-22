import type { ConfigService } from '@nestjs/config';
import type { EachMessagePayload } from 'kafkajs';
import { z } from 'zod';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { TelemetryMetricsPort } from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { KafkaService } from '../../infra/kafka.service';
import type { RedisService } from '../../infra/redis.service';
import {
  BaseIdempotentKafkaConsumer,
  KAFKA_MAX_PROCESS_ATTEMPTS,
} from './base-idempotent-kafka.consumer';

type MessageHandler = (payload: EachMessagePayload) => Promise<void>;

const TestEventSchema = z.object({
  eventId: z.uuid(),
  traceId: z.string().nullable(),
  payload: z.string().min(1),
});

type TestEvent = z.infer<typeof TestEventSchema>;

class DummyKafkaConsumer extends BaseIdempotentKafkaConsumer<TestEvent> {
  constructor(
    kafka: KafkaService,
    redis: RedisService,
    config: ConfigService<ApiEnvConfig, true>,
    logger: StructuredLoggerService,
    private readonly onProcess: (event: TestEvent) => Promise<void> | void,
    telemetry?: TelemetryMetricsPort,
  ) {
    super(
      kafka,
      redis,
      config,
      logger,
      {
        consumerGroupId: 'covenant-test-group',
        topic: 'covenant.test.events.v1',
        contextName: 'DummyKafkaConsumer',
        schema: TestEventSchema,
        duplicateLogPrefix: 'Duplicate test event skipped',
      },
      telemetry,
    );
  }

  protected processEvent(event: TestEvent): Promise<void> | void {
    return this.onProcess(event);
  }
}

describe('BaseIdempotentKafkaConsumer', () => {
  it('connects, subscribes, forwards messages and disconnects cleanly outside test env', async () => {
    let messageHandler: MessageHandler | undefined;

    const connect = jest.fn().mockResolvedValue(undefined);
    const subscribe = jest.fn().mockResolvedValue(undefined);
    const disconnect = jest.fn().mockResolvedValue(undefined);
    const run = jest.fn(
      (options: {
        eachMessage: (payload: EachMessagePayload) => Promise<void>;
      }) => {
        messageHandler = options.eachMessage;
        return Promise.resolve();
      },
    );

    const createConsumer = jest.fn(() => ({
      connect,
      subscribe,
      run,
      disconnect,
    }));
    const acquireIdempotencyLock = jest.fn().mockResolvedValue(true);
    const markIdempotencyDone = jest.fn().mockResolvedValue(undefined);
    const processed: string[] = [];

    const consumer = new DummyKafkaConsumer(
      {
        createConsumer,
        publishDlq: jest.fn(),
      } as unknown as KafkaService,
      {
        acquireIdempotencyLock,
        markIdempotencyDone,
      } as unknown as RedisService,
      { get: jest.fn(() => 'production') } as unknown as ConfigService<
        ApiEnvConfig,
        true
      >,
      new StructuredLoggerService(),
      (event) => {
        processed.push(event.payload);
      },
    );

    await consumer.onModuleInit();
    expect(createConsumer).toHaveBeenCalledWith('covenant-test-group');
    expect(connect).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledWith({
      topic: 'covenant.test.events.v1',
      fromBeginning: false,
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ autoCommit: true }),
    );

    const eventId = '550e8400-e29b-41d4-a716-446655440123';
    await messageHandler?.({
      topic: 'covenant.test.events.v1',
      partition: 0,
      heartbeat: () => Promise.resolve(),
      pause: () => () => undefined,
      message: {
        key: Buffer.from('key-1'),
        value: Buffer.from(
          JSON.stringify({ eventId, traceId: null, payload: 'ok' }),
        ),
        timestamp: '0',
        attributes: 0,
        offset: '0',
        headers: {},
      },
    });
    expect(processed).toEqual(['ok']);
    expect(markIdempotencyDone).toHaveBeenCalledWith(
      'covenant-test-group',
      eventId,
    );

    await consumer.onModuleDestroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('records OTel spans/metrics and rolls back idempotency lock when processEvent throws synchronously', async () => {
    const withSpan = jest.fn(
      (
        _name: string,
        _attributes: Record<string, string | number | boolean>,
        fn: () => Promise<unknown>,
      ) => fn(),
    );
    const recordKafkaConsume = jest.fn();
    const acquireIdempotencyLock = jest.fn().mockResolvedValue(true);
    const releaseIdempotencyLock = jest.fn().mockResolvedValue(undefined);
    const markIdempotencyDone = jest.fn().mockResolvedValue(undefined);

    let shouldFail = true;
    const consumer = new DummyKafkaConsumer(
      {
        createConsumer: jest.fn(),
        publishDlq: jest.fn(),
      } as unknown as KafkaService,
      {
        acquireIdempotencyLock,
        releaseIdempotencyLock,
        markIdempotencyDone,
        incrementCounterWithTtl: jest.fn().mockResolvedValue(1),
      } as unknown as RedisService,
      { get: jest.fn(() => 'test') } as unknown as ConfigService<
        ApiEnvConfig,
        true
      >,
      new StructuredLoggerService(),
      () => {
        if (shouldFail) {
          shouldFail = false;
          throw new Error('Sync gateway error');
        }
      },
      {
        withSpan,
        recordKafkaConsume,
      } as unknown as TelemetryMetricsPort,
    );

    const eventId = '550e8400-e29b-41d4-a716-446655440456';
    const raw = JSON.stringify({ eventId, traceId: null, payload: 'ping' });

    await expect(
      consumer.handleRawMessage('covenant.test.events.v1', raw),
    ).rejects.toThrow('Sync gateway error');
    expect(releaseIdempotencyLock).toHaveBeenCalledWith(
      'covenant-test-group',
      eventId,
    );
    expect(recordKafkaConsume).not.toHaveBeenCalled();
    expect(markIdempotencyDone).not.toHaveBeenCalled();

    await expect(
      consumer.handleRawMessage('covenant.test.events.v1', raw),
    ).resolves.toBe('processed');
    expect(withSpan).toHaveBeenCalledWith(
      'kafka.consume',
      {
        'messaging.system': 'kafka',
        'messaging.destination.name': 'covenant.test.events.v1',
        'messaging.consumer.group.name': 'covenant-test-group',
      },
      expect.any(Function),
    );
    expect(recordKafkaConsume).toHaveBeenCalledWith(
      'covenant.test.events.v1',
      'covenant-test-group',
      'processed',
      expect.any(Number),
    );
  });

  describe('poison pill', () => {
    const eventId = '550e8400-e29b-41d4-a716-446655440789';
    const raw = JSON.stringify({ eventId, traceId: null, payload: 'ping' });

    function poisonedConsumer(publishDlq: jest.Mock) {
      const attempts = new Map<string, number>();
      const redis = {
        acquireIdempotencyLock: jest.fn().mockResolvedValue(true),
        releaseIdempotencyLock: jest.fn().mockResolvedValue(undefined),
        markIdempotencyDone: jest.fn().mockResolvedValue(undefined),
        incrementCounterWithTtl: jest.fn((key: string) => {
          const next = (attempts.get(key) ?? 0) + 1;
          attempts.set(key, next);
          return Promise.resolve(next);
        }),
      };
      const consumer = new DummyKafkaConsumer(
        { createConsumer: jest.fn(), publishDlq } as unknown as KafkaService,
        redis as unknown as RedisService,
        { get: jest.fn(() => 'test') } as unknown as ConfigService<
          ApiEnvConfig,
          true
        >,
        new StructuredLoggerService(),
        () => {
          throw new Error('handler always fails');
        },
      );
      return { consumer, redis };
    }

    it('sends a message that keeps failing to the DLQ instead of blocking the partition', async () => {
      const publishDlq = jest.fn().mockResolvedValue(undefined);
      const { consumer, redis } = poisonedConsumer(publishDlq);

      for (let attempt = 1; attempt < KAFKA_MAX_PROCESS_ATTEMPTS; attempt++) {
        await expect(
          consumer.handleRawMessage('covenant.test.events.v1', raw),
        ).rejects.toThrow('handler always fails');
      }
      await expect(
        consumer.handleRawMessage('covenant.test.events.v1', raw),
      ).resolves.toBe('dlq');

      expect(publishDlq).toHaveBeenCalledTimes(1);
      expect(publishDlq).toHaveBeenCalledWith(
        'covenant.test.events.v1',
        raw,
        `Processing failed after ${KAFKA_MAX_PROCESS_ATTEMPTS} attempts: handler always fails`,
        null,
      );
      expect(redis.releaseIdempotencyLock).toHaveBeenCalledTimes(
        KAFKA_MAX_PROCESS_ATTEMPTS - 1,
      );
      expect(redis.markIdempotencyDone).toHaveBeenCalledTimes(1);
    });

    it('keeps the message for redelivery when the DLQ publish itself fails', async () => {
      const publishDlq = jest.fn().mockRejectedValue(new Error('dlq down'));
      const { consumer, redis } = poisonedConsumer(publishDlq);

      for (let attempt = 1; attempt < KAFKA_MAX_PROCESS_ATTEMPTS; attempt++) {
        await expect(
          consumer.handleRawMessage('covenant.test.events.v1', raw),
        ).rejects.toThrow('handler always fails');
      }
      await expect(
        consumer.handleRawMessage('covenant.test.events.v1', raw),
      ).rejects.toThrow('dlq down');
      expect(redis.releaseIdempotencyLock).toHaveBeenCalledTimes(
        KAFKA_MAX_PROCESS_ATTEMPTS,
      );
      expect(redis.markIdempotencyDone).not.toHaveBeenCalled();
    });

    it('falls back to a bounded local counter and still routes poison pills to DLQ when Redis counter fails', async () => {
      const publishDlq = jest.fn().mockResolvedValue(undefined);
      const releaseIdempotencyLock = jest.fn().mockResolvedValue(undefined);
      const logger = new StructuredLoggerService();
      const emitEvent = jest.spyOn(logger, 'emitEvent').mockImplementation();
      const consumer = new DummyKafkaConsumer(
        { createConsumer: jest.fn(), publishDlq } as unknown as KafkaService,
        {
          acquireIdempotencyLock: jest.fn().mockResolvedValue(true),
          releaseIdempotencyLock,
          markIdempotencyDone: jest.fn().mockResolvedValue(undefined),
          incrementCounterWithTtl: jest
            .fn()
            .mockRejectedValue(new Error('redis down')),
        } as unknown as RedisService,
        { get: jest.fn(() => 'test') } as unknown as ConfigService<
          ApiEnvConfig,
          true
        >,
        logger,
        () => {
          throw new Error('poison event');
        },
      );

      for (let attempt = 1; attempt < KAFKA_MAX_PROCESS_ATTEMPTS; attempt++) {
        await expect(
          consumer.handleRawMessage('covenant.test.events.v1', raw),
        ).rejects.toThrow('poison event');
      }
      await expect(
        consumer.handleRawMessage('covenant.test.events.v1', raw),
      ).resolves.toBe('dlq');
      expect(publishDlq).toHaveBeenCalledTimes(1);
      expect(emitEvent).toHaveBeenCalledWith(
        'warn',
        expect.stringContaining('local fallback'),
        expect.objectContaining({ errorCode: 'KAFKA_RETRY_COUNTER_FALLBACK' }),
      );
    });
  });

  describe('lease de processamento e marcador concluído', () => {
    const eventId = '550e8400-e29b-41d4-a716-446655440999';
    const raw = JSON.stringify({ eventId, traceId: null, payload: 'ok' });

    function leaseConsumer(
      redis: Partial<Record<keyof RedisService, jest.Mock>>,
    ) {
      const logger = new StructuredLoggerService();
      const emitEvent = jest.spyOn(logger, 'emitEvent').mockImplementation();
      const onProcess = jest.fn();
      const consumer = new DummyKafkaConsumer(
        {
          createConsumer: jest.fn(),
          publishDlq: jest.fn(),
        } as unknown as KafkaService,
        redis as unknown as RedisService,
        { get: jest.fn(() => 'test') } as unknown as ConfigService<
          ApiEnvConfig,
          true
        >,
        logger,
        onProcess,
      );
      return { consumer, emitEvent, onProcess };
    }

    it('trata como duplicado quando o lease está ocupado ou o evento já foi concluído', async () => {
      const markIdempotencyDone = jest.fn();
      const { consumer, onProcess } = leaseConsumer({
        acquireIdempotencyLock: jest.fn().mockResolvedValue(false),
        markIdempotencyDone,
      });

      await expect(
        consumer.handleRawMessage('covenant.test.events.v1', raw),
      ).resolves.toBe('duplicate');
      expect(onProcess).not.toHaveBeenCalled();
      expect(markIdempotencyDone).not.toHaveBeenCalled();
    });

    it('grava o marcador só depois do processamento e não relança se a gravação falhar', async () => {
      const order: string[] = [];
      const markIdempotencyDone = jest.fn(() => {
        order.push('done');
        return Promise.reject(new Error('redis down'));
      });
      const { consumer, emitEvent, onProcess } = leaseConsumer({
        acquireIdempotencyLock: jest.fn().mockResolvedValue(true),
        markIdempotencyDone,
      });
      onProcess.mockImplementation(() => {
        order.push('process');
      });

      await expect(
        consumer.handleRawMessage('covenant.test.events.v1', raw),
      ).resolves.toBe('processed');
      expect(order).toEqual(['process', 'done']);
      expect(emitEvent).toHaveBeenCalledWith(
        'warn',
        expect.stringContaining(eventId),
        expect.objectContaining({ errorCode: 'KAFKA_IDEMPOTENCY_DONE_FAILED' }),
      );
    });
  });

  it('keeps boot alive when the broker is down and retries the consumer start in background', async () => {
    jest.useFakeTimers();
    try {
      const connect = jest
        .fn()
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValue(undefined);
      const subscribe = jest.fn().mockResolvedValue(undefined);
      const run = jest.fn().mockResolvedValue(undefined);
      const disconnect = jest.fn().mockResolvedValue(undefined);
      const logger = new StructuredLoggerService();
      const emitEvent = jest.spyOn(logger, 'emitEvent').mockImplementation();

      const consumer = new DummyKafkaConsumer(
        {
          createConsumer: jest.fn(() => ({
            connect,
            subscribe,
            run,
            disconnect,
          })),
          publishDlq: jest.fn(),
        } as unknown as KafkaService,
        {} as RedisService,
        { get: jest.fn(() => 'production') } as unknown as ConfigService<
          ApiEnvConfig,
          true
        >,
        logger,
        () => undefined,
      );

      await expect(consumer.onModuleInit()).resolves.toBeUndefined();
      expect(run).not.toHaveBeenCalled();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(emitEvent).toHaveBeenCalledWith(
        'warn',
        expect.stringContaining('tentativa 1'),
        { context: 'DummyKafkaConsumer' },
      );

      await jest.advanceTimersByTimeAsync(1_000);
      expect(connect).toHaveBeenCalledTimes(2);
      expect(run).toHaveBeenCalledTimes(1);

      await consumer.onModuleDestroy();
    } finally {
      jest.useRealTimers();
    }
  });
});
