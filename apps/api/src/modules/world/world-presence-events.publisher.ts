import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  KAFKA_TOPICS,
  type WorldMapId,
  type WorldPresenceEventType,
  WorldPresenceEventSchema,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { KafkaService } from '../../infra/kafka.service';
import type { WorldSocketAccount } from './world-socket-session.resolver';

/**
 * Publica eventos de presença (entrada/saída de mapa) no Redpanda.
 * Presença é efêmera e não nasce de uma transação no PostgreSQL, então não passa pelo Outbox:
 * o envio é best-effort e uma falha nunca derruba o loop de sincronização.
 */
@Injectable()
export class WorldPresenceEventsPublisher {
  constructor(
    private readonly kafka: KafkaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async publish(
    eventType: WorldPresenceEventType,
    account: WorldSocketAccount,
    mapId: WorldMapId,
  ): Promise<void> {
    const event = WorldPresenceEventSchema.parse({
      eventId: randomUUID(),
      eventType,
      accountId: account.accountId,
      username: account.username,
      mapId,
      occurredAt: new Date().toISOString(),
      traceId: null,
    });
    try {
      await this.kafka.publish(
        KAFKA_TOPICS.WORLD_PRESENCE,
        account.accountId,
        event,
      );
    } catch (error) {
      this.logger.emitEvent(
        'warn',
        `World presence event not published: ${String(error)}`,
        {
          context: WorldPresenceEventsPublisher.name,
          errorCode: 'WORLD_PRESENCE_PUBLISH_FAILED',
        },
      );
    }
  }
}
