import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type AdminKafkaSummaryResponse,
  KAFKA_TOPICS,
  formatUnknownError,
} from '@covenant/shared';
import { type Consumer, Kafka } from 'kafkajs';
import type { ApiEnvConfig } from '../config/env.schema';
import { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../common/telemetry/telemetry.port';
import {
  buildKafkaAdminFallback,
  collectKafkaAdminSummary,
} from './kafka-admin.util';
import { buildKafkaClientConfig } from './kafka-client-config.util';
import { KafkaProducerLink } from './kafka-producer-link';
import {
  type LocalEventHandler,
  LocalEventDispatcher,
} from './local-event-dispatcher';

interface KafkaBrokerLink {
  readonly client: Kafka;
  readonly producer: KafkaProducerLink;
}

export const KAFKA_DISABLED_MESSAGE =
  'Kafka desligado (KAFKA_ENABLED=false): eventos entregues no próprio processo';

/**
 * Publica eventos do outbox. Com `KAFKA_ENABLED=true` usa o broker Kafka
 * (Redpanda no local, Kafka no CI); com `false` entrega direto aos
 * consumidores registrados na própria API (produção sem broker gerenciado).
 */
@Injectable()
export class KafkaService implements OnModuleInit, OnModuleDestroy {
  private readonly broker: KafkaBrokerLink | null;
  private readonly local = new LocalEventDispatcher();
  private readonly consumers: Consumer[] = [];
  private readonly replicationFactor: number;
  private readonly autoCreateTopics: boolean;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    private readonly logger: StructuredLoggerService,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {
    this.replicationFactor = config.get('KAFKA_REPLICATION_FACTOR', {
      infer: true,
    });
    this.autoCreateTopics = config.get('KAFKA_AUTO_CREATE_TOPICS', {
      infer: true,
    });
    this.broker = config.get('KAFKA_ENABLED', { infer: true })
      ? this.createBrokerLink(new Kafka(buildKafkaClientConfig(config)))
      : null;
  }

  private createBrokerLink(client: Kafka): KafkaBrokerLink {
    return {
      client,
      producer: new KafkaProducerLink(
        client.producer({ allowAutoTopicCreation: this.autoCreateTopics }),
      ),
    };
  }

  get isBrokerEnabled(): boolean {
    return this.broker !== null;
  }

  async onModuleInit(): Promise<void> {
    if (!this.broker) {
      this.logger.emitEvent('info', KAFKA_DISABLED_MESSAGE, {
        context: KafkaService.name,
      });
      return;
    }
    if (this.autoCreateTopics) {
      await this.ensureTopics([
        KAFKA_TOPICS.WORLD_EVENTS,
        KAFKA_TOPICS.NOTIFICATIONS_EMAIL,
        KAFKA_TOPICS.DLQ,
      ]).catch((error: unknown) => {
        this.logger.emitEvent(
          'warn',
          `Kafka topic bootstrap check skipped/non-fatal: ${formatUnknownError(error)}`,
          { context: KafkaService.name },
        );
      });
    }
    // Broker fora no boot não derruba a API: o /health/ready mostra o Kafka
    // indisponível e o próximo `publish` tenta conectar de novo.
    await this.broker.producer.ensureConnected().catch((error: unknown) => {
      this.logger.emitEvent(
        'warn',
        `Kafka producer indisponível no boot; nova tentativa no próximo envio: ${formatUnknownError(error)}`,
        { context: KafkaService.name },
      );
    });
  }

  private requireBroker(): KafkaBrokerLink {
    if (!this.broker) {
      throw new Error(KAFKA_DISABLED_MESSAGE);
    }
    return this.broker;
  }

  async ensureTopics(topics: readonly string[]): Promise<void> {
    const admin = this.requireBroker().client.admin();
    try {
      await admin.connect();
      const existing = new Set(await admin.listTopics());
      const missing = topics.filter((topic) => !existing.has(topic));
      if (missing.length === 0) {
        return;
      }
      await admin.createTopics({
        waitForLeaders: true,
        topics: missing.map((topic) => ({
          topic,
          numPartitions: 2,
          replicationFactor: this.replicationFactor,
        })),
      });
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }

  async describeCluster(): Promise<number> {
    const admin = this.requireBroker().client.admin();
    try {
      await admin.connect();
      const cluster = await admin.describeCluster();
      return cluster.brokers.length;
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }

  /** Sem broker, o consumidor recebe as mensagens direto do relay. */
  registerLocalHandler(topic: string, handler: LocalEventHandler): void {
    this.local.register(topic, handler);
  }

  async publish(
    topic: string,
    key: string,
    payload: unknown,
    headers?: Record<string, string>,
  ): Promise<void> {
    const execute = async () => {
      await this.deliver(topic, key, JSON.stringify(payload), headers);
      this.telemetry?.recordKafkaPublish(topic, topic === KAFKA_TOPICS.DLQ);
    };

    if (!this.telemetry) {
      await execute();
      return;
    }

    await this.telemetry.withSpan(
      'kafka.publish',
      {
        'messaging.system': this.broker ? 'kafka' : 'in-process',
        'messaging.destination.name': topic,
      },
      execute,
    );
  }

  private async deliver(
    topic: string,
    key: string,
    value: string,
    headers?: Record<string, string>,
  ): Promise<void> {
    if (this.broker) {
      await this.broker.producer.send({
        topic,
        messages: [{ key, value, headers }],
      });
      return;
    }
    if (topic === KAFKA_TOPICS.DLQ && !this.local.hasHandler(topic)) {
      this.logLocalDlq(value);
      return;
    }
    await this.local.dispatch(topic, value);
  }

  /** Sem broker a DLQ é o log de erro (o motivo, nunca o conteúdo). */
  private logLocalDlq(value: string): void {
    const entry = JSON.parse(value) as {
      readonly originalTopic?: string;
      readonly reason?: string;
    };
    this.logger.emitEvent(
      'error',
      `Evento enviado à DLQ local (${entry.originalTopic ?? 'desconhecido'}): ${entry.reason ?? 'sem motivo'}`,
      { context: KafkaService.name, errorCode: 'KAFKA_LOCAL_DLQ' },
    );
  }

  async publishDlq(
    originalTopic: string,
    rawValue: string,
    reason: string,
    traceId: string | null,
  ): Promise<void> {
    try {
      await this.publish(
        KAFKA_TOPICS.DLQ,
        originalTopic,
        {
          originalTopic,
          reason,
          rawValue,
          failedAt: new Date().toISOString(),
        },
        traceId ? { trace_id: traceId } : undefined,
      );
    } catch (error) {
      this.logger.emitEvent(
        'error',
        `Failed publishing to DLQ: ${formatUnknownError(error)}`,
        {
          context: KafkaService.name,
          errorCode: 'KAFKA_DLQ_ERROR',
          traceId,
        },
      );
      // Relança: engolir o erro deixava o consumer confirmar o offset e a
      // mensagem sumia sem chegar à DLQ.
      throw error;
    }
  }

  createConsumer(groupId: string): Consumer {
    const consumer = this.requireBroker().client.consumer({ groupId });
    this.consumers.push(consumer);
    return consumer;
  }

  inspectAdminSummary(timeoutMs = 3000): Promise<AdminKafkaSummaryResponse> {
    if (!this.broker) {
      return Promise.resolve(buildKafkaAdminFallback());
    }
    return collectKafkaAdminSummary(this.broker.client.admin(), timeoutMs);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(
      this.consumers.map((consumer) => consumer.disconnect()),
    );
    await this.broker?.producer.disconnect();
  }
}
