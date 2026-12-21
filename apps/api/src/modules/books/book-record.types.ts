import type { Prisma } from '@prisma/client';

export const BOOK_RECORD_SELECT = {
  id: true,
  authorAccountId: true,
  authorCharacterName: true,
  title: true,
  status: true,
  moderationStatus: true,
  moderationNote: true,
  reportCount: true,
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
  | { readonly status: 'invalid_state'; readonly currentStatus: string }
  | { readonly status: 'revision_conflict'; readonly currentRevision: number }
  | {
      readonly status: 'applied';
      readonly book: PersistedBook;
      readonly replacedContentKey?: string;
    };

export type BookOwnership = {
  readonly bookId: string;
  readonly accountId: string;
};
