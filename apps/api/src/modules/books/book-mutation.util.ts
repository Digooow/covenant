import { randomUUID } from 'node:crypto';
import { KAFKA_TOPICS, WorldTickerEventSchema } from '@covenant/shared';
import { OutboxStatus, type Prisma } from '@prisma/client';
import type { BookMutationResult, PersistedBook } from './book-record.types';

export const BOOK_PUBLISHED_FALLBACK_USERNAME = 'Aventureiro';
const BOOK_TICKER_SUMMARY_MAX = 200;

export function buildBookPublishedOutboxEvent(params: {
  readonly accountId: string;
  readonly username: string | null;
  readonly book: Pick<PersistedBook, 'id' | 'title' | 'authorCharacterName'>;
  readonly now?: Date;
}): Prisma.OutboxEventUncheckedCreateInput {
  const username = params.username ?? BOOK_PUBLISHED_FALLBACK_USERNAME;
  const authorLabel = params.book.authorCharacterName ?? username;
  const summary = `${authorLabel} publicou "${params.book.title}".`.slice(
    0,
    BOOK_TICKER_SUMMARY_MAX,
  );
  const eventId = randomUUID();
  const payload = WorldTickerEventSchema.parse({
    eventId,
    eventType: 'book.published',
    accountId: params.accountId,
    username,
    summary,
    occurredAt: (params.now ?? new Date()).toISOString(),
    traceId: null,
  });
  return {
    id: eventId,
    aggregateType: 'Book',
    aggregateId: params.book.id,
    eventType: KAFKA_TOPICS.WORLD_EVENTS,
    payload,
    status: OutboxStatus.PENDING,
  };
}

export function classifyBookMutationMiss(
  current: { readonly status: string; readonly revision: number } | null,
  expectedStatus: 'DRAFT' | 'SIGNED' | 'PUBLISHED',
): Exclude<BookMutationResult, { readonly status: 'applied' }> {
  if (!current) {
    return { status: 'not_found' };
  }
  if (current.status !== expectedStatus) {
    return { status: 'invalid_state', currentStatus: current.status };
  }
  return { status: 'revision_conflict', currentRevision: current.revision };
}
