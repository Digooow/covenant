import { hostname } from 'node:os';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  KAFKA_TOPICS,
  WorldTickerEventSchema,
  type WorldTickerEvent,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import { KafkaService } from '../../infra/kafka.service';
import { RedisService } from '../../infra/redis.service';
import { WorldGateway } from '../world/world.gateway';
import { BaseIdempotentKafkaConsumer } from './base-idempotent-kafka.consumer';

const CONSUMER_GROUP_PREFIX = 'covenant-world-ticker';

/**
 * Cada réplica da API tem o próprio consumer group, para que todas recebam
 * todos os eventos do ticker e avisem os sockets conectados nelas. Com um
 * group só, cada evento ia para uma réplica e os jogadores das outras não
 * viam nada (e o histórico recente ficava incompleto).
 */
export function worldTickerConsumerGroupId(
  replicaName: string = hostname(),
): string {
  const safeName = replicaName.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64);
  return safeName
    ? `${CONSUMER_GROUP_PREFIX}.${safeName}`
    : CONSUMER_GROUP_PREFIX;
}

@Injectable()
export class WorldEventsConsumerService extends BaseIdempotentKafkaConsumer<WorldTickerEvent> {
  constructor(
    kafka: KafkaService,
    redis: RedisService,
    private readonly worldGateway: WorldGateway,
    config: ConfigService<ApiEnvConfig, true>,
    logger: StructuredLoggerService,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    telemetry?: TelemetryMetricsPort,
  ) {
    super(
      kafka,
      redis,
      config,
      logger,
      {
        consumerGroupId: worldTickerConsumerGroupId(),
        topic: KAFKA_TOPICS.WORLD_EVENTS,
        contextName: WorldEventsConsumerService.name,
        schema: WorldTickerEventSchema,
        duplicateLogPrefix: 'Duplicate Kafka event skipped',
        // O nome do grupo muda a cada deploy (hostname); sem offset gravado o
        // grupo antigo some em vez de somar lag no painel admin.
        commitOffsets: false,
      },
      telemetry,
    );
  }

  protected processEvent(event: WorldTickerEvent): void {
    this.worldGateway.broadcastGlobalEvent(event);
  }
}
