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

const mockProducer = {
  connect: jest.fn(),
  send: jest.fn(),
  disconnect: jest.fn(),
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

describe('KafkaService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
});
