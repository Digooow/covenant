import type { ConfigService } from '@nestjs/config';
import { Kafka } from 'kafkajs';
import type { ApiEnvConfig } from '../config/env.schema';
import type { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import { KafkaService } from './kafka.service';

const mockAdmin = {
  connect: jest.fn(),
  listTopics: jest.fn(),
  createTopics: jest.fn(),
  describeCluster: jest.fn(),
  disconnect: jest.fn(),
};

const producerListeners = new Map<string, () => void>();
const mockProducer = {
  connect: jest.fn(),
  send: jest.fn(),
  disconnect: jest.fn(),
  events: { DISCONNECT: 'producer.disconnect' },
  on: jest.fn((event: string, listener: () => void) => {
    producerListeners.set(event, listener);
    return () => producerListeners.delete(event);
  }),
};

jest.mock('kafkajs', () => ({
  logLevel: { ERROR: 1 },
  Kafka: jest.fn(() => ({
    admin: () => mockAdmin,
    producer: () => mockProducer,
    consumer: jest.fn(),
  })),
}));

function createKafkaConfigMock(): ConfigService<ApiEnvConfig, true> {
  const values: Record<string, unknown> = {
    KAFKA_ENABLED: true,
    KAFKA_BROKERS: '127.0.0.1:19092',
    KAFKA_SSL: false,
    KAFKA_SSL_CA_PEM: '',
    KAFKA_SSL_CERT_PEM: '',
    KAFKA_SSL_KEY_PEM: '',
    KAFKA_SASL_MECHANISM: '',
    KAFKA_SASL_USERNAME: '',
    KAFKA_SASL_PASSWORD: '',
    KAFKA_CONNECT_TIMEOUT_MS: 3000,
    KAFKA_REPLICATION_FACTOR: 1,
    KAFKA_AUTO_CREATE_TOPICS: true,
  };
  return {
    get: jest.fn((key: keyof ApiEnvConfig) => values[key]),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

function createService(emitEvent = jest.fn()): KafkaService {
  const logger = { emitEvent } as unknown as StructuredLoggerService;
  return new KafkaService(createKafkaConfigMock(), logger);
}

describe('KafkaService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    producerListeners.clear();
    mockAdmin.connect.mockResolvedValue(undefined);
    mockAdmin.listTopics.mockResolvedValue([
      'covenant.world.events.v1',
      'covenant.notifications.email.v1',
      'covenant.dlq.v1',
    ]);
    mockProducer.send.mockResolvedValue(undefined);
    mockAdmin.disconnect.mockResolvedValue(undefined);
    mockProducer.connect.mockResolvedValue(undefined);
    mockProducer.disconnect.mockResolvedValue(undefined);
  });

  it('logs structured object errors without [object Object] on bootstrap and DLQ failures', async () => {
    const emitEvent = jest.fn();
    const logger = { emitEvent } as unknown as StructuredLoggerService;
    const service = new KafkaService(createKafkaConfigMock(), logger);

    expect(Kafka).toHaveBeenCalledTimes(1);

    mockAdmin.connect.mockRejectedValueOnce({
      code: 'ECONNREFUSED',
      broker: '127.0.0.1:19092',
    });

    await service.onModuleInit();

    expect(emitEvent).toHaveBeenCalledWith(
      'warn',
      'Kafka topic bootstrap check skipped/non-fatal: {"code":"ECONNREFUSED","broker":"127.0.0.1:19092"}',
      { context: 'KafkaService' },
    );

    mockProducer.send.mockRejectedValueOnce({
      retriable: false,
      detail: 'Broker down',
    });

    await expect(
      service.publishDlq(
        'covenant.world.events.v1',
        '{"ok":true}',
        'Retries exhausted',
        'a'.repeat(32),
      ),
    ).rejects.toEqual({ retriable: false, detail: 'Broker down' });

    expect(emitEvent).toHaveBeenCalledWith(
      'error',
      'Failed publishing to DLQ: {"retriable":false,"detail":"Broker down"}',
      {
        context: 'KafkaService',
        errorCode: 'KAFKA_DLQ_ERROR',
        traceId: 'a'.repeat(32),
      },
    );
  });

  it('keeps boot alive when the producer cannot connect and reconnects on the next publish', async () => {
    const emitEvent = jest.fn();
    const service = createService(emitEvent);
    mockProducer.connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(emitEvent).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('Kafka producer indisponível no boot'),
      { context: 'KafkaService' },
    );

    await service.publish('covenant.world.events.v1', 'k', { ok: true });
    expect(mockProducer.connect).toHaveBeenCalledTimes(2);
    expect(mockProducer.send).toHaveBeenCalledTimes(1);
  });

  it('reconnects after the producer emits DISCONNECT', async () => {
    const service = createService();
    await service.onModuleInit();
    await service.publish('covenant.world.events.v1', 'k', { ok: true });
    expect(mockProducer.connect).toHaveBeenCalledTimes(1);

    producerListeners.get('producer.disconnect')?.();
    await service.publish('covenant.world.events.v1', 'k', { ok: true });
    expect(mockProducer.connect).toHaveBeenCalledTimes(2);
  });

  it('reconnects on the next publish after a send failure', async () => {
    const service = createService();
    await service.onModuleInit();
    mockProducer.send.mockRejectedValueOnce(new Error('Connection closed'));

    await expect(
      service.publish('covenant.world.events.v1', 'k', { ok: true }),
    ).rejects.toThrow('Connection closed');
    await service.publish('covenant.world.events.v1', 'k', { ok: true });

    expect(mockProducer.connect).toHaveBeenCalledTimes(2);
    expect(mockProducer.send).toHaveBeenCalledTimes(2);
  });

  it('shares one connect attempt between concurrent publishes and skips disconnect when never connected', async () => {
    const service = createService();
    mockProducer.connect.mockRejectedValueOnce(new Error('down'));
    await service.onModuleInit();

    await Promise.all([
      service.publish('covenant.world.events.v1', 'a', {}),
      service.publish('covenant.world.events.v1', 'b', {}),
    ]);
    expect(mockProducer.connect).toHaveBeenCalledTimes(2);

    await service.onModuleDestroy();
    expect(mockProducer.disconnect).toHaveBeenCalledTimes(1);

    const idle = createService();
    mockProducer.connect.mockRejectedValueOnce(new Error('down'));
    await idle.onModuleInit();
    await idle.onModuleDestroy();
    expect(mockProducer.disconnect).toHaveBeenCalledTimes(1);
  });
});
