import { Injectable } from '@nestjs/common';
import { OutboxStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';

export interface ClaimedOutboxEvent {
  readonly id: string;
  readonly aggregateId: string;
  readonly eventType: string;
  readonly payload: unknown;
  readonly retryCount: number;
}

export interface RecordOutboxFailureParams {
  readonly id: string;
  readonly retryCount: number;
  readonly lastError: string;
  readonly exhausted: boolean;
}

@Injectable()
export class OutboxEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  claimPendingBatch(
    batchSize: number,
    leaseSeconds: number,
  ): Promise<ClaimedOutboxEvent[]> {
    return this.prisma.$transaction((tx) => {
      return tx.$queryRaw<ClaimedOutboxEvent[]>`
        WITH claimed AS (
          SELECT id
          FROM "OutboxEvent"
          WHERE "status" = ${OutboxStatus.PENDING}::"OutboxStatus"
            AND ("processedAt" IS NULL OR "processedAt" < NOW() - make_interval(secs => ${leaseSeconds}))
            AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= NOW())
          ORDER BY "createdAt" ASC
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboxEvent" AS o
        SET "processedAt" = NOW()
        FROM claimed
        WHERE o.id = claimed.id
        RETURNING o.id, o."aggregateId", o."eventType", o.payload, o."retryCount"
      `;
    });
  }

  /** Há evento PENDING fora do lote (aguardando retry ou com lease de outra réplica)? */
  async hasPendingEvents(): Promise<boolean> {
    const row = await this.prisma.outboxEvent.findFirst({
      where: { status: OutboxStatus.PENDING },
      select: { id: true },
    });
    return row !== null;
  }

  async markBatchPublished(eventIds: readonly string[]): Promise<void> {
    if (eventIds.length === 0) {
      return;
    }

    await this.prisma.outboxEvent.updateMany({
      where: { id: { in: [...eventIds] } },
      data: { status: OutboxStatus.PUBLISHED, processedAt: new Date() },
    });
  }

  async recordDeliveryFailure(
    params: RecordOutboxFailureParams,
  ): Promise<void> {
    const backoffMs = Math.min(
      60_000,
      2_000 * 2 ** Math.max(0, params.retryCount - 1),
    );
    await this.prisma.outboxEvent.update({
      where: { id: params.id },
      data: {
        retryCount: params.retryCount,
        lastError: params.lastError,
        processedAt: params.exhausted ? new Date() : null,
        nextRetryAt: params.exhausted ? null : new Date(Date.now() + backoffMs),
        ...(params.exhausted ? { status: OutboxStatus.FAILED } : {}),
      },
    });
  }
}
