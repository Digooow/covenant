import { KAFKA_TOPICS } from '@covenant/shared';
import { OutboxStatus } from '@prisma/client';
import {
  BOOK_PUBLISHED_FALLBACK_USERNAME,
  buildBookPublishedOutboxEvent,
  classifyBookMutationMiss,
} from './book-mutation.util';

const ACCOUNT_ID = '7d0c6a3e-2b9f-4c1e-9a55-3f1d2e4b6a70';

const book = {
  id: 'book-1',
  title: 'Crônicas do Porto',
  authorCharacterName: 'Lyra',
};

describe('book-mutation.util', () => {
  it('monta o evento de Outbox da publicação com o nome do personagem', () => {
    const event = buildBookPublishedOutboxEvent({
      accountId: ACCOUNT_ID,
      username: 'viajante',
      book,
      now: new Date('2026-12-17T00:00:00.000Z'),
    });
    expect(event).toMatchObject({
      aggregateType: 'Book',
      aggregateId: 'book-1',
      eventType: KAFKA_TOPICS.WORLD_EVENTS,
      status: OutboxStatus.PENDING,
      payload: {
        eventType: 'book.published',
        accountId: ACCOUNT_ID,
        username: 'viajante',
        summary: 'Lyra publicou "Crônicas do Porto".',
        occurredAt: '2026-12-17T00:00:00.000Z',
        traceId: null,
      },
    });
    expect(event.id).toEqual((event.payload as { eventId: string }).eventId);
  });

  it('usa o nome de conta padrão e corta o resumo em 200 caracteres', () => {
    const event = buildBookPublishedOutboxEvent({
      accountId: ACCOUNT_ID,
      username: null,
      book: { ...book, authorCharacterName: null, title: 'x'.repeat(300) },
    });
    const payload = event.payload as { username: string; summary: string };
    expect(payload.username).toBe(BOOK_PUBLISHED_FALLBACK_USERNAME);
    expect(payload.summary).toHaveLength(200);
    expect(payload.summary.startsWith(BOOK_PUBLISHED_FALLBACK_USERNAME)).toBe(
      true,
    );
  });

  it('classifica a falha de mutação por ausência, estado ou revisão', () => {
    expect(classifyBookMutationMiss(null, 'DRAFT')).toEqual({
      status: 'not_found',
    });
    expect(
      classifyBookMutationMiss({ status: 'SIGNED', revision: 2 }, 'DRAFT'),
    ).toEqual({ status: 'invalid_state', currentStatus: 'SIGNED' });
    expect(
      classifyBookMutationMiss({ status: 'DRAFT', revision: 3 }, 'DRAFT'),
    ).toEqual({ status: 'revision_conflict', currentRevision: 3 });
  });
});
