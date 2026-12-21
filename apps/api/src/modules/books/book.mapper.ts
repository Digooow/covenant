import {
  type BookDetail,
  BookDetailSchema,
  type BookSummary,
  BookSummarySchema,
} from '@covenant/shared';
import type { PersistedBook } from './book.repository';

function toIsoOrNull(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function buildSummaryFields(record: PersistedBook, viewerAccountId: string) {
  return {
    bookId: record.id,
    title: record.title,
    status: record.status,
    moderationStatus: record.moderationStatus,
    moderationNote: record.moderationNote,
    reportCount: record.reportCount,
    excerpt: record.excerpt,
    wordCount: record.wordCount,
    revision: record.revision,
    authorCharacterName: record.authorCharacterName,
    isOwner:
      record.authorAccountId !== null &&
      record.authorAccountId === viewerAccountId,
    signedAt: toIsoOrNull(record.signedAt),
    publishedAt: toIsoOrNull(record.publishedAt),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toBookSummary(
  record: PersistedBook,
  viewerAccountId: string,
): BookSummary {
  return BookSummarySchema.parse(buildSummaryFields(record, viewerAccountId));
}

export function toBookDetail(
  record: PersistedBook,
  viewerAccountId: string,
  content: string,
): BookDetail {
  return BookDetailSchema.parse({
    ...buildSummaryFields(record, viewerAccountId),
    content,
    contentSha256: record.contentSha256,
  });
}
