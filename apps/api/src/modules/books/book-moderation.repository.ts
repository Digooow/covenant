import { Injectable, Optional } from '@nestjs/common';
import type { BookModerationAction } from '@covenant/shared';
import type { Prisma } from '@prisma/client';
import { sanitizeLogValue } from '../../common/telemetry/log-redactor.util';
import { OutboxWriteSignal } from '../../infra/outbox-write.signal';
import { PrismaService } from '../../infra/prisma.service';
import {
  buildBookPublishedOutboxEvent,
  classifyBookMutationMiss,
} from './book-mutation.util';
import {
  BOOK_RECORD_SELECT,
  type BookMutationResult,
  type BookPage,
  type BookPagination,
} from './book-record.types';

const BOOK_REPORTED_ACTION = 'book.reported';

export type BookReportResult = {
  readonly status: 'applied' | 'not_found' | 'own_book' | 'duplicate';
};

const MODERATION_ORDER = [
  { reportCount: 'desc' },
  { updatedAt: 'asc' },
  { id: 'asc' },
] as const satisfies Prisma.BookOrderByWithRelationInput[];

export interface ModerateBookParams {
  readonly bookId: string;
  readonly moderatorAccountId: string;
  readonly action: BookModerationAction;
  readonly note?: string;
}

function buildModerationData(
  params: ModerateBookParams,
  now: Date,
): Prisma.BookUncheckedUpdateManyInput {
  const base = {
    moderatedAt: now,
    moderatedByAccountId: params.moderatorAccountId,
    moderationNote: params.note ?? null,
  };
  switch (params.action) {
    case 'approve':
      return {
        ...base,
        status: 'PUBLISHED',
        moderationStatus: 'APPROVED',
        publishedAt: now,
        reportCount: 0,
      };
    case 'reject':
      return {
        ...base,
        moderationStatus: 'REJECTED',
        publishedAt: null,
      };
    case 'archive':
      return {
        ...base,
        moderationStatus: 'ARCHIVED',
        publishedAt: null,
      };
    case 'return_to_draft':
      return {
        ...base,
        status: 'DRAFT',
        moderationStatus: 'NOT_SUBMITTED',
        signedAt: null,
        publishedAt: null,
      };
  }
}

@Injectable()
export class BookModerationRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly outboxSignal?: OutboxWriteSignal,
  ) {}

  async findModerationQueuePage(pagination: BookPagination): Promise<BookPage> {
    const where: Prisma.BookWhereInput = {
      status: 'PUBLISHED',
      OR: [
        { moderationStatus: 'PENDING_REVIEW' },
        { moderationStatus: 'APPROVED', reportCount: { gt: 0 } },
      ],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.book.findMany({
        where,
        orderBy: MODERATION_ORDER,
        take: pagination.limit,
        skip: pagination.offset,
        select: BOOK_RECORD_SELECT,
      }),
      this.prisma.book.count({ where }),
    ]);
    return { items, total };
  }

  applyDecision(params: ModerateBookParams): Promise<BookMutationResult> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const where: Prisma.BookWhereInput = {
        id: params.bookId,
        status: 'PUBLISHED',
        ...(params.action === 'return_to_draft'
          ? { authorAccountId: { not: null } }
          : {}),
      };
      const claim = await tx.book.updateMany({
        where,
        data: buildModerationData(params, now),
      });
      if (claim.count === 0) {
        const current = await tx.book.findUnique({
          where: { id: params.bookId },
          select: { status: true, revision: true },
        });
        return classifyBookMutationMiss(current, 'PUBLISHED');
      }
      const book = await tx.book.findUniqueOrThrow({
        where: { id: params.bookId },
        select: BOOK_RECORD_SELECT,
      });
      if (params.action === 'approve') {
        const author = book.authorAccountId
          ? await tx.account.findUnique({
              where: { id: book.authorAccountId },
              select: { username: true },
            })
          : null;
        await tx.outboxEvent.create({
          data: buildBookPublishedOutboxEvent({
            accountId: book.authorAccountId ?? params.moderatorAccountId,
            username: author?.username ?? book.authorCharacterName,
            book,
            now,
          }),
        });
        this.outboxSignal?.notify();
      }
      return { status: 'applied', book };
    });
  }

  /**
   * Uma denúncia por pessoa e livro, nunca do próprio autor, e com o motivo
   * guardado no AuditLog para a moderação ler. Contagem e registro saem na
   * mesma transação, então uma denúncia repetida não sobe o reportCount.
   */
  reportPublishedBook(params: {
    readonly bookId: string;
    readonly reporterAccountId: string;
    readonly reporterRole: string;
    readonly reason: string;
    readonly traceId: string | null;
  }): Promise<BookReportResult> {
    const resource = `book:${params.bookId}`;
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.book.findFirst({
        where: {
          id: params.bookId,
          status: 'PUBLISHED',
          moderationStatus: 'APPROVED',
        },
        select: { authorAccountId: true },
      });
      if (!target) return { status: 'not_found' };
      if (target.authorAccountId === params.reporterAccountId) {
        return { status: 'own_book' };
      }
      const previous = await tx.auditLog.findFirst({
        where: {
          actorAccountId: params.reporterAccountId,
          action: BOOK_REPORTED_ACTION,
          resource,
        },
        select: { id: true },
      });
      if (previous) return { status: 'duplicate' };
      await tx.book.updateMany({
        where: { id: params.bookId },
        data: { reportCount: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          actorAccountId: params.reporterAccountId,
          actorRole: params.reporterRole,
          action: BOOK_REPORTED_ACTION,
          resource,
          outcome: 'SUCCESS',
          traceId: params.traceId,
          metadata: {
            reason: sanitizeLogValue(params.reason),
          } as Prisma.InputJsonValue,
        },
      });
      return { status: 'applied' };
    });
  }
}
