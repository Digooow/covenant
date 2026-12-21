import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';
import { classifyBookMutationMiss } from './book-mutation.util';
import {
  BOOK_RECORD_SELECT,
  type BookContentSnapshot,
  type BookMutationResult,
  type BookOwnership,
  type BookPage,
  type BookPagination,
  type PersistedBook,
} from './book-record.types';

export * from './book-record.types';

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
    return this.findPage(
      { status: 'PUBLISHED', moderationStatus: 'APPROVED' },
      PUBLISHED_ORDER,
      pagination,
    );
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
    isModerator = false,
  ): Promise<PersistedBook | null> {
    const orClauses: Prisma.BookWhereInput[] = [
      { status: 'PUBLISHED', moderationStatus: 'APPROVED' },
      { authorAccountId: accountId },
    ];
    if (isModerator) {
      orClauses.push({ status: 'PUBLISHED' });
    }
    return this.prisma.book.findFirst({
      where: {
        id: bookId,
        OR: orClauses,
      },
      select: BOOK_RECORD_SELECT,
    });
  }

  findDraftState(
    bookId: string,
    accountId: string,
  ): Promise<{ readonly status: string; readonly revision: number } | null> {
    return this.prisma.book.findFirst({
      where: { id: bookId, authorAccountId: accountId },
      select: { status: true, revision: true },
    });
  }

  async createDraft(
    params: {
      readonly bookId: string;
      readonly accountId: string;
    } & BookContentSnapshot,
  ): Promise<BookMutationResult> {
    const { bookId, accountId, ...snapshot } = params;
    const book = await this.prisma.book.create({
      data: { id: bookId, authorAccountId: accountId, ...snapshot },
      select: BOOK_RECORD_SELECT,
    });
    return { status: 'applied', book };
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
    return this.prisma.$transaction((tx) =>
      this.transition(tx, params, 'SIGNED', {
        status: 'PUBLISHED',
        moderationStatus: 'PENDING_REVIEW',
        publishedAt: null,
      }),
    );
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
    return classifyBookMutationMiss(current, expectedStatus);
  }
}
