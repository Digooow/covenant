import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { formatUnknownError } from '@covenant/shared';
import type { Consumer } from 'kafkajs';
import type { ZodType } from 'zod';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type {
  KafkaConsumeOutcome,
  TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { KafkaService } from '../../infra/kafka.service';
import type { RedisService } from '../../infra/redis.service';
import { KafkaConsumerBoot } from './kafka-consumer-boot';
import { KafkaFailedAttemptsCounter } from './kafka-failed-attempts.counter';

/** Falhas de `processEvent` por evento antes de mandá-lo para a DLQ. */
export const KAFKA_MAX_PROCESS_ATTEMPTS = 5;

export interface IdempotentKafkaEvent {
  readonly eventId: string;
  readonly traceId: string | null;
}

export interface IdempotentKafkaConsumerOptions<
  TEvent extends IdempotentKafkaEvent,
> {
  readonly consumerGroupId: string;
  readonly topic: string;
  readonly contextName: string;
  readonly schema: ZodType<TEvent>;
  readonly duplicateLogPrefix: string;
  readonly decodeErrorMessage?: string;
  readonly redactDlqPayload?: boolean;
  /**
   * `false` não grava offset no Kafka: o grupo some quando a réplica sai, em
   * vez de ficar órfão com lag crescente. Só para consumidores que só querem
   * eventos novos (o ticker do mundo, um grupo por réplica).
   */
  readonly commitOffsets?: boolean;
}

export abstract class BaseIdempotentKafkaConsumer<
  TEvent extends IdempotentKafkaEvent,
>
  implements OnModuleInit, OnModuleDestroy
{
  private consumer: Consumer | null = null;
  private boot: KafkaConsumerBoot | null = null;
  private readonly failedAttempts = new KafkaFailedAttemptsCounter();

  protected constructor(
    protected readonly kafka: KafkaService,
    protected readonly redis: RedisService,
    protected readonly config: ConfigService<ApiEnvConfig, true>,
    protected readonly logger: StructuredLoggerService,
    protected readonly options: IdempotentKafkaConsumerOptions<TEvent>,
    protected readonly telemetry?: TelemetryMetricsPort,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') {
      return;
    }
    if (!this.config.get('KAFKA_ENABLED', { infer: true })) {
      // Sem broker: o relay do outbox entrega direto aqui, no mesmo processo.
      this.kafka.registerLocalHandler(this.options.topic, (rawValue) =>
        this.handleRawMessage(this.options.topic, rawValue),
      );
      return;
    }

    const consumer = this.kafka.createConsumer(this.options.consumerGroupId);
    this.consumer = consumer;
    // Broker fora no boot não derruba a API: a primeira tentativa roda aqui e
    // as seguintes ficam em segundo plano, com espera crescente.
    this.boot = new KafkaConsumerBoot({
      start: () => this.startConsumer(consumer),
      onFailure: (error, attempt, delayMs) => {
        this.logger.emitEvent(
          'warn',
          `Consumer Kafka não iniciou (tentativa ${attempt}); nova tentativa em ${delayMs} ms: ${formatUnknownError(error)}`,
          { context: this.options.contextName },
        );
      },
    });
    await this.boot.begin();
  }

  private async startConsumer(consumer: Consumer): Promise<void> {
    try {
      await consumer.connect();
      await consumer.subscribe({
        topic: this.options.topic,
        fromBeginning: false,
      });
      await consumer.run({
        autoCommit: this.options.commitOffsets ?? true,
        eachMessage: async ({ topic, message }) => {
          const rawValue = message.value?.toString('utf8') ?? '';
          await this.handleRawMessage(topic, rawValue);
        },
      });
    } catch (error) {
      // Desconecta para a próxima tentativa recomeçar do zero (o KafkaJS
      // recusa `subscribe` em um consumer que já está rodando).
      await consumer.disconnect().catch(() => undefined);
      throw error;
    }
  }

  async handleRawMessage(
    topic: string,
    rawValue: string,
  ): Promise<KafkaConsumeOutcome> {
    const startedAt = performance.now();
    const execute = async (): Promise<KafkaConsumeOutcome> => {
      const outcome = await this.consumeMessage(topic, rawValue);
      this.telemetry?.recordKafkaConsume(
        topic,
        this.options.consumerGroupId,
        outcome,
        Math.max(0, performance.now() - startedAt),
      );
      return outcome;
    };

    if (!this.telemetry) {
      return execute();
    }

    return this.telemetry.withSpan(
      'kafka.consume',
      {
        'messaging.system': 'kafka',
        'messaging.destination.name': topic,
        'messaging.consumer.group.name': this.options.consumerGroupId,
      },
      execute,
    );
  }

  protected decodePayload(rawValue: string): unknown {
    return JSON.parse(rawValue) as unknown;
  }

  protected abstract processEvent(event: TEvent): Promise<void> | void;

  private async consumeMessage(
    topic: string,
    rawValue: string,
  ): Promise<KafkaConsumeOutcome> {
    const event = await this.parseAndValidateEvent(topic, rawValue);
    if (!event) {
      return 'dlq';
    }

    // Lease curto: se o processo cair no meio, ele expira e a reentrega volta.
    const leaseAcquired = await this.redis.acquireIdempotencyLock(
      this.options.consumerGroupId,
      event.eventId,
    );
    if (!leaseAcquired) {
      this.logger.emitEvent(
        'debug',
        `${this.options.duplicateLogPrefix}: ${event.eventId}`,
        { context: this.options.contextName, traceId: event.traceId },
      );
      return 'duplicate';
    }

    return this.executeWithIdempotencyRollback(event, topic, rawValue);
  }

  private dlqPayloadFor(rawValue: string): string {
    return this.options.redactDlqPayload
      ? JSON.stringify({ redacted: true })
      : rawValue;
  }

  private async parseAndValidateEvent(
    topic: string,
    rawValue: string,
  ): Promise<TEvent | null> {
    const dlqPayload = this.dlqPayloadFor(rawValue);
    let decoded: unknown;
    try {
      decoded = this.decodePayload(rawValue);
    } catch {
      await this.kafka.publishDlq(
        topic,
        dlqPayload,
        this.options.decodeErrorMessage ?? 'Invalid JSON payload',
        null,
      );
      return null;
    }

    const parsed = this.options.schema.safeParse(decoded);
    if (!parsed.success) {
      await this.kafka.publishDlq(
        topic,
        dlqPayload,
        `Zod schema mismatch: ${parsed.error.issues.map((i) => i.path.join('.')).join(',')}`,
        null,
      );
      return null;
    }

    return parsed.data;
  }

  /**
   * Uma mensagem que sempre falha travava a partição. Depois de
   * KAFKA_MAX_PROCESS_ATTEMPTS falhas o evento vai para a DLQ e recebe o
   * marcador "concluído", então reentregas viram `duplicate`. O marcador só é
   * gravado depois do sucesso (ou da DLQ); erro transitório solta o lease.
   */
  private async executeWithIdempotencyRollback(
    event: TEvent,
    topic: string,
    rawValue: string,
  ): Promise<KafkaConsumeOutcome> {
    const attemptKey = `kafka_attempts:${this.options.consumerGroupId}:${event.eventId}`;
    try {
      await this.processEvent(event);
    } catch (error) {
      const attempts = await this.countFailedAttempt(event, attemptKey);
      if (attempts < KAFKA_MAX_PROCESS_ATTEMPTS) {
        await this.releaseLock(event);
        throw error;
      }
      try {
        await this.kafka.publishDlq(
          topic,
          this.dlqPayloadFor(rawValue),
          `Processing failed after ${attempts} attempts: ${error instanceof Error ? error.message : 'unknown error'}`,
          event.traceId,
        );
      } catch (dlqError) {
        await this.releaseLock(event);
        throw dlqError;
      }
      return this.finishEvent(event, attemptKey, 'dlq');
    }
    return this.finishEvent(event, attemptKey, 'processed');
  }

  private async finishEvent(
    event: TEvent,
    attemptKey: string,
    outcome: KafkaConsumeOutcome,
  ): Promise<KafkaConsumeOutcome> {
    this.failedAttempts.forget(attemptKey);
    try {
      await this.redis.markIdempotencyDone(
        this.options.consumerGroupId,
        event.eventId,
      );
    } catch (error) {
      // O efeito já aconteceu: relançar reentregaria e duplicaria. Sem o
      // marcador, o lease expira e uma reentrega tardia pode reprocessar.
      this.warnEvent(
        `Marcador de idempotência não gravado para ${event.eventId}: ${formatUnknownError(error)}`,
        'KAFKA_IDEMPOTENCY_DONE_FAILED',
      );
    }
    return outcome;
  }

  private countFailedAttempt(
    event: TEvent,
    attemptKey: string,
  ): Promise<number> {
    return this.failedAttempts.increment(this.redis, attemptKey, (error) =>
      this.warnEvent(
        `Redis retry counter unavailable; using local fallback for ${event.eventId}: ${formatUnknownError(error)}`,
        'KAFKA_RETRY_COUNTER_FALLBACK',
      ),
    );
  }

  private releaseLock(event: TEvent): Promise<void> {
    return this.redis
      .releaseIdempotencyLock(this.options.consumerGroupId, event.eventId)
      .catch((error: unknown) =>
        this.warnEvent(
          `Failed to release lock ${event.eventId}: ${formatUnknownError(error)}`,
          'KAFKA_LOCK_RELEASE_FAILED',
        ),
      );
  }

  private warnEvent(message: string, errorCode: string): void {
    const ctx = this.options.contextName;
    this.logger.emitEvent('warn', message, { context: ctx, errorCode });
  }

  async onModuleDestroy(): Promise<void> {
    this.boot?.stop();
    if (this.consumer) {
      await this.consumer.disconnect().catch(() => undefined);
    }
  }
}
