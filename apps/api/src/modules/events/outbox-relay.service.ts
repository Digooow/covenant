import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { formatUnknownError } from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { KafkaService } from '../../infra/kafka.service';
import {
  type ClaimedOutboxEvent,
  OutboxEventRepository,
} from './outbox-event.repository';

const OUTBOX_BATCH_SIZE = 25;
const OUTBOX_LEASE_SECONDS = 60;
const OUTBOX_IDLE_POLL_MS = 750;
const OUTBOX_BUSY_POLL_MS = 100;
const MAX_OUTBOX_RETRIES = 5;
const MAX_LAST_ERROR_LENGTH = 500;

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private currentBatchPromise: Promise<void> | null = null;

  constructor(
    private readonly outboxRepository: OutboxEventRepository,
    private readonly kafka: KafkaService,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    private readonly logger: StructuredLoggerService,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') {
      return;
    }
    this.scheduleNext(OUTBOX_BUSY_POLL_MS);
  }

  async processPendingBatch(): Promise<number> {
    const pendingRows = await this.outboxRepository.claimPendingBatch(
      OUTBOX_BATCH_SIZE,
      OUTBOX_LEASE_SECONDS,
    );

    if (pendingRows.length === 0) {
      return 0;
    }

    const outcomes = await Promise.all(
      pendingRows.map((row) => this.publishOutboxRow(row)),
    );
    const publishedIds = outcomes.filter((id): id is string => id !== null);

    if (publishedIds.length > 0) {
      await this.outboxRepository.markBatchPublished(publishedIds);
    }

    return pendingRows.length;
  }

  private async publishOutboxRow(
    row: ClaimedOutboxEvent,
  ): Promise<string | null> {
    const traceId = this.extractTraceId(row.payload);
    try {
      await this.kafka.publish(row.eventType, row.aggregateId, row.payload, {
        eventId: row.id,
        ...(traceId
          ? { traceparent: `00-${traceId}-0000000000000001-01` }
          : {}),
      });
      return row.id;
    } catch (error) {
      await this.recordDeliveryFailure(row, error, traceId);
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.currentBatchPromise !== null) {
      await this.currentBatchPromise.catch(() => undefined);
    }
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) {
      return;
    }
    this.pollTimer = setTimeout(() => {
      this.currentBatchPromise = this.runSafeTick();
    }, delayMs);
  }

  private async runSafeTick(): Promise<void> {
    let processedCount = 0;
    try {
      processedCount = await this.processPendingBatch();
    } catch (error) {
      this.logger.emitEvent(
        'warn',
        `Outbox relay cycle failed: ${formatUnknownError(error)}`,
        {
          context: OutboxRelayService.name,
          errorCode: 'OUTBOX_POLL_WARN',
        },
      );
    } finally {
      this.currentBatchPromise = null;
      this.scheduleNext(
        processedCount >= OUTBOX_BATCH_SIZE
          ? OUTBOX_BUSY_POLL_MS
          : OUTBOX_IDLE_POLL_MS,
      );
    }
  }

  private async recordDeliveryFailure(
    row: ClaimedOutboxEvent,
    error: unknown,
    traceId: string | null,
  ): Promise<void> {
    const nextRetry = row.retryCount + 1;
    const reason =
      error instanceof Error ? error.message : 'Kafka publish failed';
    const exhausted = nextRetry >= MAX_OUTBOX_RETRIES;

    await this.outboxRepository.recordDeliveryFailure({
      id: row.id,
      retryCount: nextRetry,
      lastError: reason.slice(0, MAX_LAST_ERROR_LENGTH),
      exhausted,
    });

    if (exhausted) {
      await this.kafka.publishDlq(
        row.eventType,
        JSON.stringify(row.payload),
        `Outbox retries exhausted (${MAX_OUTBOX_RETRIES}): ${reason}`,
        traceId,
      );
    }
  }

  private extractTraceId(payload: unknown): string | null {
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'traceId' in payload
    ) {
      const value = (payload as { traceId?: unknown }).traceId;
      return typeof value === 'string' && value.length === 32 ? value : null;
    }
    return null;
  }
}
