import type { ConfigService } from '@nestjs/config';
import { KAFKA_TOPICS } from '@covenant/shared';
import { Kafka } from 'kafkajs';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  KAFKA_DISABLED_MESSAGE,
  KafkaService,
} from '../../infra/kafka.service';
import type { RedisService } from '../../infra/redis.service';
import type { WorldGateway } from '../world/world.gateway';
import { WorldEventsConsumerService } from './world-events.consumer';

jest.mock('kafkajs', () => ({
  logLevel: { ERROR: 1 },
  Kafka: jest.fn(),
}));

const LOCAL_ENV: Partial<Record<keyof ApiEnvConfig, unknown>> = {
  NODE_ENV: 'production',
  KAFKA_ENABLED: false,
  KAFKA_REPLICATION_FACTOR: 1,
  KAFKA_AUTO_CREATE_TOPICS: true,
};

const configMock = {
  get: jest.fn((key: keyof ApiEnvConfig) => LOCAL_ENV[key]),
} as unknown as ConfigService<ApiEnvConfig, true>;

const tickerEvent = {
  eventId: '7b0c2f4e-1d3a-4c5b-9e8f-0a1b2c3d4e5f',
  eventType: 'account.registered',
  accountId: '7b0c2f4e-1d3a-4c5b-9e8f-0a1b2c3d4e60',
  username: 'Rhea_Lume',
  summary: 'Rhea_Lume ingressou no mundo de Covenant.',
  occurredAt: '2026-12-25T19:30:00.000Z',
  traceId: null,
};

function createLocalHarness(broadcast: jest.Mock = jest.fn()) {
  const emitEvent = jest.fn();
  const logger = { emitEvent } as unknown as StructuredLoggerService;
  const kafka = new KafkaService(configMock, logger);
  const redis = {
    acquireIdempotencyLock: jest.fn().mockResolvedValue(true),
    markIdempotencyDone: jest.fn().mockResolvedValue(undefined),
    releaseIdempotencyLock: jest.fn().mockResolvedValue(undefined),
    incrementCounterWithTtl: jest.fn().mockResolvedValue(1),
  } as unknown as RedisService;
  const consumer = new WorldEventsConsumerService(
    kafka,
    redis,
    { broadcastGlobalEvent: broadcast } as unknown as WorldGateway,
    configMock,
    logger,
  );
  return { kafka, consumer, emitEvent, broadcast };
}

describe('Entrega de eventos no próprio processo (KAFKA_ENABLED=false)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('não cria cliente Kafka nem conecta no boot', async () => {
    const { kafka, emitEvent } = createLocalHarness();

    await kafka.onModuleInit();

    expect(Kafka).not.toHaveBeenCalled();
    expect(kafka.isBrokerEnabled).toBe(false);
    expect(emitEvent).toHaveBeenCalledWith('info', KAFKA_DISABLED_MESSAGE, {
      context: 'KafkaService',
    });
    expect(() => kafka.createConsumer('qualquer')).toThrow(
      KAFKA_DISABLED_MESSAGE,
    );
    await expect(kafka.inspectAdminSummary()).resolves.toMatchObject({
      available: false,
      topics: [],
    });
    await expect(kafka.onModuleDestroy()).resolves.toBeUndefined();
  });

  it('entrega o evento publicado pelo relay direto ao consumidor registrado', async () => {
    const { kafka, consumer, broadcast } = createLocalHarness();
    await consumer.onModuleInit();

    await kafka.publish(KAFKA_TOPICS.WORLD_EVENTS, 'conta-1', tickerEvent);

    expect(broadcast).toHaveBeenCalledWith(tickerEvent);
  });

  it('devolve o erro do consumidor ao relay para o outbox tentar de novo', async () => {
    const failing = jest.fn(() => {
      throw new Error('socket indisponível');
    });
    const { kafka, consumer } = createLocalHarness(failing);
    await consumer.onModuleInit();

    await expect(
      kafka.publish(KAFKA_TOPICS.WORLD_EVENTS, 'conta-1', tickerEvent),
    ).rejects.toThrow('socket indisponível');
  });

  it('recusa publicar em tópico sem consumidor e registra a DLQ no log', async () => {
    const { kafka, emitEvent } = createLocalHarness();

    await expect(
      kafka.publish(KAFKA_TOPICS.NOTIFICATIONS_EMAIL, 'conta-1', {}),
    ).rejects.toThrow('Nenhum consumidor local registrado');

    await kafka.publishDlq(
      KAFKA_TOPICS.WORLD_EVENTS,
      '{"redacted":true}',
      'Zod schema mismatch: eventId',
      null,
    );
    expect(emitEvent).toHaveBeenCalledWith(
      'error',
      `Evento enviado à DLQ local (${KAFKA_TOPICS.WORLD_EVENTS}): Zod schema mismatch: eventId`,
      { context: 'KafkaService', errorCode: 'KAFKA_LOCAL_DLQ' },
    );
  });
});
