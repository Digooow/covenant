import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { formatUnknownError } from '@covenant/shared';
import {
  sanitizeLogValue,
  StructuredLoggerService,
} from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { KafkaService } from '../../infra/kafka.service';
import { OutboxWriteSignal } from '../../infra/outbox-write.signal';
import {
  type ClaimedOutboxEvent,
  OutboxEventRepository,
} from './outbox-event.repository';
import {
  OUTBOX_POLL_TIMING,
  type OutboxPollDelay,
  OutboxPollSchedule,
} from './outbox-poll-schedule';

const OUTBOX_BATCH_SIZE = 25;
const OUTBOX_LEASE_SECONDS = 60;
const MAX_OUTBOX_RETRIES = 5;
const MAX_LAST_ERROR_LENGTH = 500;

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private currentBatchPromise: Promise<void> | null = null;
  private pendingDelayMs = 0;
  private dormant = false;
  private unsubscribeWrites: (() => void) | null = null;
  private readonly schedule = new OutboxPollSchedule(Date.now());

  constructor(
    private readonly outboxRepository: OutboxEventRepository,
    private readonly kafka: KafkaService,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    private readonly logger: StructuredLoggerService,
    private readonly outboxWrites: OutboxWriteSignal,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') {
      return;
    }
    this.unsubscribeWrites = this.outboxWrites.onWrite(() =>
      this.markActivity(),
    );
    this.scheduleNext(OUTBOX_POLL_TIMING.BUSY_MS);
  }

  markActivity(): void {
    this.schedule.markActivity(Date.now());
    if (this.currentBatchPromise !== null) {
      return;
    }
    if (this.dormant) {
      this.scheduleNext(OUTBOX_POLL_TIMING.BUSY_MS);
      return;
    }
    const isBackingOff =
      this.pollTimer !== null &&
      this.pendingDelayMs > OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
    if (!isBackingOff) {
      return;
    }
    clearTimeout(this.pollTimer ?? undefined);
    this.scheduleNext(OUTBOX_POLL_TIMING.BUSY_MS);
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
    this.unsubscribeWrites?.();
    this.unsubscribeWrites = null;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.currentBatchPromise !== null) {
      await this.currentBatchPromise.catch(() => undefined);
    }
  }

  private scheduleNext(delayMs: OutboxPollDelay): void {
    this.dormant = delayMs === null;
    if (this.stopped || delayMs === null) {
      return;
    }
    this.pendingDelayMs = delayMs;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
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
      const nextDelay = await this.resolveNextDelay(processedCount);
      this.currentBatchPromise = null;
      this.scheduleNext(nextDelay);
    }
  }

  private async resolveNextDelay(
    processedCount: number,
  ): Promise<OutboxPollDelay> {
    const idleAtBoot =
      processedCount === 0 &&
      this.schedule.isBootProbePending() &&
      !(await this.hasPendingEvents());
    const sleepNow = idleAtBoot && this.schedule.isBootProbePending();
    this.schedule.endBootProbe();
    if (sleepNow) {
      return null;
    }
    return this.schedule.nextDelayMs(
      processedCount,
      OUTBOX_BATCH_SIZE,
      Date.now(),
    );
  }

  private async hasPendingEvents(): Promise<boolean> {
    try {
      return await this.outboxRepository.hasPendingEvents();
    } catch (error) {
      this.logger.emitEvent(
        'warn',
        `Outbox boot probe failed, keeping the idle backoff: ${formatUnknownError(error)}`,
        {
          context: OutboxRelayService.name,
          errorCode: 'OUTBOX_POLL_WARN',
        },
      );
      return true;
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
      await this.kafka
        .publishDlq(
          row.eventType,
          JSON.stringify(sanitizeLogValue(row.payload)),
          `Outbox retries exhausted (${MAX_OUTBOX_RETRIES}): ${reason}`,
          traceId,
        )
        .catch((dlqErr: unknown) => {
          this.logger.emitEvent(
            'error',
            `Failed to publish exhausted outbox row ${row.id} to DLQ: ${formatUnknownError(dlqErr)}`,
            {
              context: OutboxRelayService.name,
              errorCode: 'OUTBOX_DLQ_PUBLISH_ERROR',
              traceId,
            },
          );
        });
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
