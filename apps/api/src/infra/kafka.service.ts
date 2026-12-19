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
import { collectKafkaAdminSummary } from './kafka-admin.util';
import { KafkaProducerLink } from './kafka-producer-link';
import {
  type Consumer,
  Kafka,
  type KafkaConfig,
  type SASLOptions,
  logLevel,
} from 'kafkajs';
import type { ApiEnvConfig } from '../config/env.schema';
import { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../common/telemetry/telemetry.port';

function normalizePem(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('base64:')) {
    return Buffer.from(trimmed.slice('base64:'.length), 'base64').toString(
      'utf8',
    );
  }
  return trimmed.replaceAll(String.raw`\n`, '\n');
}

function buildSaslOptions(
  config: ConfigService<ApiEnvConfig, true>,
): SASLOptions | undefined {
  const mechanism = config.get('KAFKA_SASL_MECHANISM', { infer: true });
  const username = config.get('KAFKA_SASL_USERNAME', { infer: true }).trim();
  const password = config.get('KAFKA_SASL_PASSWORD', { infer: true }).trim();
  if (!mechanism || !username || !password) {
    return undefined;
  }
  return { mechanism, username, password };
}

function buildKafkaClientConfig(
  config: ConfigService<ApiEnvConfig, true>,
): KafkaConfig {
  const brokers = config
    .get('KAFKA_BROKERS', { infer: true })
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const sslEnabled = config.get('KAFKA_SSL', { infer: true });
  const caPem = normalizePem(config.get('KAFKA_SSL_CA_PEM', { infer: true }));
  const certPem = normalizePem(
    config.get('KAFKA_SSL_CERT_PEM', { infer: true }),
  );
  const keyPem = normalizePem(config.get('KAFKA_SSL_KEY_PEM', { infer: true }));
  const sasl = buildSaslOptions(config);
  const connectTimeoutMs = config.get('KAFKA_CONNECT_TIMEOUT_MS', {
    infer: true,
  });

  const sslConfig =
    sslEnabled || caPem || certPem || keyPem
      ? {
          rejectUnauthorized: true,
          ...(caPem ? { ca: [caPem] } : {}),
          ...(certPem ? { cert: certPem } : {}),
          ...(keyPem ? { key: keyPem } : {}),
        }
      : undefined;

  return {
    clientId: 'covenant-api',
    brokers,
    connectionTimeout: connectTimeoutMs,
    requestTimeout: connectTimeoutMs,
    retry: { retries: 3, initialRetryTime: 200 },
    logLevel: logLevel.ERROR,
    ...(sslConfig ? { ssl: sslConfig } : {}),
    ...(sasl ? { sasl } : {}),
  };
}

@Injectable()
export class KafkaService implements OnModuleInit, OnModuleDestroy {
  private readonly kafka: Kafka;
  private readonly producer: KafkaProducerLink;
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
    this.kafka = new Kafka(buildKafkaClientConfig(config));
    this.producer = new KafkaProducerLink(
      this.kafka.producer({ allowAutoTopicCreation: this.autoCreateTopics }),
    );
  }

  async onModuleInit(): Promise<void> {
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
    await this.producer.ensureConnected().catch((error: unknown) => {
      this.logger.emitEvent(
        'warn',
        `Kafka producer indisponível no boot; nova tentativa no próximo envio: ${formatUnknownError(error)}`,
        { context: KafkaService.name },
      );
    });
  }

  async ensureTopics(topics: readonly string[]): Promise<void> {
    const admin = this.kafka.admin();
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
    const admin = this.kafka.admin();
    try {
      await admin.connect();
      const cluster = await admin.describeCluster();
      return cluster.brokers.length;
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }

  async publish(
    topic: string,
    key: string,
    payload: unknown,
    headers?: Record<string, string>,
  ): Promise<void> {
    const execute = async () => {
      await this.producer.send({
        topic,
        messages: [
          {
            key,
            value: JSON.stringify(payload),
            headers,
          },
        ],
      });
      this.telemetry?.recordKafkaPublish(topic, topic === KAFKA_TOPICS.DLQ);
    };

    if (!this.telemetry) {
      await execute();
      return;
    }

    await this.telemetry.withSpan(
      'kafka.publish',
      {
        'messaging.system': 'kafka',
        'messaging.destination.name': topic,
      },
      execute,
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
    const consumer = this.kafka.consumer({ groupId });
    this.consumers.push(consumer);
    return consumer;
  }

  inspectAdminSummary(timeoutMs = 3000): Promise<AdminKafkaSummaryResponse> {
    return collectKafkaAdminSummary(this.kafka.admin(), timeoutMs);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(
      this.consumers.map((consumer) => consumer.disconnect()),
    );
    await this.producer.disconnect();
  }
}
