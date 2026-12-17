import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  BOOK_MAX_DRAFTS_PER_ACCOUNT,
  KAFKA_TOPICS,
  WorldTickerEventSchema,
} from '@covenant/shared';
import { OutboxStatus, type Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';

export const BOOK_RECORD_SELECT = {
  id: true,
  authorAccountId: true,
  authorCharacterName: true,
  title: true,
  status: true,
  revision: true,
  contentKey: true,
  contentSha256: true,
  wordCount: true,
  excerpt: true,
  signedAt: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.BookSelect;

export type PersistedBook = Prisma.BookGetPayload<{
  select: typeof BOOK_RECORD_SELECT;
}>;

export interface BookContentSnapshot {
  readonly title: string;
  readonly contentKey: string;
  readonly contentSha256: string;
  readonly contentLength: number;
  readonly wordCount: number;
  readonly excerpt: string;
}

export interface BookPagination {
  readonly limit: number;
  readonly offset: number;
}

export interface BookPage {
  readonly items: PersistedBook[];
  readonly total: number;
}

export type BookMutationResult =
  | { readonly status: 'not_found' }
  | { readonly status: 'character_not_found' }
  | { readonly status: 'limit_reached' }
  | { readonly status: 'invalid_state'; readonly currentStatus: string }
  | { readonly status: 'revision_conflict'; readonly currentRevision: number }
  | {
      readonly status: 'applied';
      readonly book: PersistedBook;
      readonly replacedContentKey?: string;
    };

type BookOwnership = { readonly bookId: string; readonly accountId: string };

const PUBLISHED_ORDER = [
  { publishedAt: 'desc' },
  { id: 'asc' },
] as const satisfies Prisma.BookOrderByWithRelationInput[];

const AUTHOR_ORDER = [
  { updatedAt: 'desc' },
  { id: 'asc' },
] as const satisfies Prisma.BookOrderByWithRelationInput[];

@Injectable()
export class BookRepository {
  constructor(private readonly prisma: PrismaService) {}

  findPublishedPage(pagination: BookPagination): Promise<BookPage> {
    return this.findPage({ status: 'PUBLISHED' }, PUBLISHED_ORDER, pagination);
  }

  findAuthorPage(
    accountId: string,
    pagination: BookPagination,
  ): Promise<BookPage> {
    return this.findPage(
      { authorAccountId: accountId },
      AUTHOR_ORDER,
      pagination,
    );
  }

  findReadable(
    bookId: string,
    accountId: string,
  ): Promise<PersistedBook | null> {
    return this.prisma.book.findFirst({
      where: {
        id: bookId,
        OR: [{ status: 'PUBLISHED' }, { authorAccountId: accountId }],
      },
      select: BOOK_RECORD_SELECT,
    });
  }

  createDraft(
    params: {
      readonly bookId: string;
      readonly accountId: string;
    } & BookContentSnapshot,
  ): Promise<BookMutationResult> {
    const { bookId, accountId, ...snapshot } = params;
    return this.prisma.$transaction(async (tx) => {
      const drafts = await tx.book.count({
        where: { authorAccountId: accountId, status: 'DRAFT' },
      });
      if (drafts >= BOOK_MAX_DRAFTS_PER_ACCOUNT) {
        return { status: 'limit_reached' };
      }
      const book = await tx.book.create({
        data: { id: bookId, authorAccountId: accountId, ...snapshot },
        select: BOOK_RECORD_SELECT,
      });
      return { status: 'applied', book };
    });
  }

  updateDraft(
    params: BookOwnership & {
      readonly expectedRevision: number;
    } & BookContentSnapshot,
  ): Promise<BookMutationResult> {
    const { bookId, accountId, expectedRevision, ...snapshot } = params;
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.book.findFirst({
        where: { id: bookId, authorAccountId: accountId },
        select: { contentKey: true },
      });
      const claim = await tx.book.updateMany({
        where: {
          id: bookId,
          authorAccountId: accountId,
          status: 'DRAFT',
          revision: expectedRevision,
        },
        data: { ...snapshot, revision: { increment: 1 } },
      });
      if (claim.count === 0 || !previous) {
        return this.resolveMiss(tx, { bookId, accountId });
      }
      const book = await tx.book.findUniqueOrThrow({
        where: { id: bookId },
        select: BOOK_RECORD_SELECT,
      });
      return {
        status: 'applied',
        book,
        replacedContentKey: previous.contentKey,
      };
    });
  }

  signDraft(
    params: BookOwnership & { readonly characterId: string },
  ): Promise<BookMutationResult> {
    return this.prisma.$transaction(async (tx) => {
      const character = await tx.character.findFirst({
        where: { id: params.characterId, accountId: params.accountId },
        select: { id: true, name: true },
      });
      if (!character) {
        return { status: 'character_not_found' };
      }
      return this.transition(tx, params, 'DRAFT', {
        status: 'SIGNED',
        authorCharacterId: character.id,
        authorCharacterName: character.name,
        signedAt: new Date(),
      });
    });
  }

  publishSigned(params: BookOwnership): Promise<BookMutationResult> {
    return this.prisma.$transaction(async (tx) => {
      const result = await this.transition(tx, params, 'SIGNED', {
        status: 'PUBLISHED',
        publishedAt: new Date(),
      });
      if (result.status === 'applied') {
        const account = await tx.account.findUnique({
          where: { id: params.accountId },
          select: { username: true },
        });
        const username = account?.username ?? 'Aventureiro';
        const authorLabel = result.book.authorCharacterName ?? username;
        const summary = `${authorLabel} publicou "${result.book.title}".`.slice(
          0,
          200,
        );
        const eventId = randomUUID();
        const payload = WorldTickerEventSchema.parse({
          eventId,
          eventType: 'book.published',
          accountId: params.accountId,
          username,
          summary,
          occurredAt: new Date().toISOString(),
          traceId: null,
        });

        await tx.outboxEvent.create({
          data: {
            id: eventId,
            aggregateType: 'Book',
            aggregateId: result.book.id,
            eventType: KAFKA_TOPICS.WORLD_EVENTS,
            payload,
            status: OutboxStatus.PENDING,
          },
        });
      }
      return result;
    });
  }

  deleteDraft(params: BookOwnership): Promise<BookMutationResult> {
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.book.findFirst({
        where: {
          id: params.bookId,
          authorAccountId: params.accountId,
          status: 'DRAFT',
        },
        select: BOOK_RECORD_SELECT,
      });
      // Apaga só se ainda for rascunho: entre o findFirst e um delete por id,
      // uma assinatura concorrente virava SIGNED e era apagada mesmo assim.
      const removed = draft
        ? await tx.book.deleteMany({
            where: {
              id: draft.id,
              authorAccountId: params.accountId,
              status: 'DRAFT',
            },
          })
        : { count: 0 };
      if (!draft || removed.count === 0) {
        return this.resolveMiss(tx, params);
      }
      return {
        status: 'applied',
        book: draft,
        replacedContentKey: draft.contentKey,
      };
    });
  }

  private async findPage(
    where: Prisma.BookWhereInput,
    orderBy: Prisma.BookOrderByWithRelationInput[],
    pagination: BookPagination,
  ): Promise<BookPage> {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.book.findMany({
        where,
        orderBy,
        take: pagination.limit,
        skip: pagination.offset,
        select: BOOK_RECORD_SELECT,
      }),
      this.prisma.book.count({ where }),
    ]);
    return { items, total };
  }

  private async transition(
    tx: Prisma.TransactionClient,
    params: BookOwnership,
    fromStatus: 'DRAFT' | 'SIGNED',
    data: Prisma.BookUncheckedUpdateManyInput,
  ): Promise<BookMutationResult> {
    const claim = await tx.book.updateMany({
      where: {
        id: params.bookId,
        authorAccountId: params.accountId,
        status: fromStatus,
      },
      data,
    });
    if (claim.count === 0) {
      return this.resolveMiss(tx, params, fromStatus);
    }
    const book = await tx.book.findUniqueOrThrow({
      where: { id: params.bookId },
      select: BOOK_RECORD_SELECT,
    });
    return { status: 'applied', book };
  }

  private async resolveMiss(
    tx: Prisma.TransactionClient,
    params: BookOwnership,
    expectedStatus: 'DRAFT' | 'SIGNED' = 'DRAFT',
  ): Promise<BookMutationResult> {
    const current = await tx.book.findFirst({
      where: { id: params.bookId, authorAccountId: params.accountId },
      select: { status: true, revision: true },
    });
    if (!current) {
      return { status: 'not_found' };
    }
    if (current.status !== expectedStatus) {
      return { status: 'invalid_state', currentStatus: current.status };
    }
    return { status: 'revision_conflict', currentRevision: current.revision };
  }
}
