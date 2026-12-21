import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import {
  BOOK_FIXTURE_ACCOUNT_ID as AUTHOR_ID,
  BOOK_FIXTURE_BOOK_ID as BOOK_ID,
  InMemoryBookContentStorage,
  createPersistedBookFixture,
} from '../../testing/book-fixtures.helper';
import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import { BookModerationRepository } from './book-moderation.repository';
import { BooksModerationService } from './books-moderation.service';

const MODERATOR_ID = '550e8400-e29b-41d4-a716-446655440999';

function mockTransactions(prisma: DeepPrismaMock): void {
  const txFn = prisma.$transaction as unknown as jest.Mock;
  txFn.mockImplementation((arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: DeepPrismaMock) => Promise<unknown>)(prisma);
    }
    return Promise.all(arg as Promise<unknown>[]);
  });
}

describe('BookModerationRepository & BooksModerationService', () => {
  let prisma: DeepPrismaMock;
  let repository: BookModerationRepository;
  let storage: InMemoryBookContentStorage;
  let auditTrail: { record: jest.Mock };
  let service: BooksModerationService;

  beforeEach(() => {
    prisma = createDeepPrismaMock();
    mockTransactions(prisma);
    repository = new BookModerationRepository(prisma);
    storage = new InMemoryBookContentStorage();
    auditTrail = { record: jest.fn().mockResolvedValue(undefined) };
    service = new BooksModerationService(
      repository,
      storage,
      auditTrail as unknown as AuditTrailService,
    );
  });

  it('lists pending review and reported approved books in the moderation queue', async () => {
    prisma.book.findMany.mockResolvedValue([]);
    prisma.book.count.mockResolvedValue(0);

    await repository.findModerationQueuePage({ limit: 10, offset: 0 });

    expect(prisma.book.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          OR: [
            { moderationStatus: 'PENDING_REVIEW' },
            { moderationStatus: 'APPROVED', reportCount: { gt: 0 } },
          ],
        },
        orderBy: [{ reportCount: 'desc' }, { updatedAt: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('approves a submitted book even when anonymized (authorAccountId = null) and emits outbox event', async () => {
    const book = createPersistedBookFixture({
      authorAccountId: null,
      authorCharacterName: 'Lyra Norte',
      status: 'PUBLISHED',
      moderationStatus: 'APPROVED',
      reportCount: 0,
      publishedAt: new Date(),
    });
    storage.objects.set(book.contentKey, 'Era uma vez um vale silencioso.');
    prisma.book.updateMany.mockResolvedValue({ count: 1 });
    prisma.book.findUniqueOrThrow.mockResolvedValue(book as never);
    prisma.outboxEvent.create.mockResolvedValue({} as never);

    const detail = await service.moderateBook({
      moderatorAccountId: MODERATOR_ID,
      moderatorRole: 'MODERATOR',
      bookId: BOOK_ID,
      input: { action: 'approve', note: 'Aprovado.' },
      traceId: 'trace-1',
    });

    expect(detail.moderationStatus).toBe('APPROVED');
    expect(detail.isOwner).toBe(false);
    expect(prisma.account.findUnique).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        aggregateType: 'Book',
        aggregateId: BOOK_ID,
        payload: expect.objectContaining({
          eventType: 'book.published',
          username: 'Lyra Norte',
        }) as unknown,
      }) as unknown,
    });
    expect(auditTrail.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'book.moderation.approve' }),
    );
  });

  it('guards return_to_draft to require a non-null authorAccountId and maps misses', async () => {
    prisma.book.updateMany.mockResolvedValue({ count: 0 });
    prisma.book.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'PUBLISHED', revision: 2 } as never);

    await expect(
      service.moderateBook({
        moderatorAccountId: MODERATOR_ID,
        moderatorRole: 'ADMIN',
        bookId: BOOK_ID,
        input: { action: 'return_to_draft' },
        traceId: null,
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.moderateBook({
        moderatorAccountId: MODERATOR_ID,
        moderatorRole: 'ADMIN',
        bookId: BOOK_ID,
        input: { action: 'return_to_draft' },
        traceId: null,
      }),
    ).rejects.toThrow(ConflictException);

    expect(prisma.book.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          id: BOOK_ID,
          status: 'PUBLISHED',
          authorAccountId: { not: null },
        },
      }),
    );
  });

  it('rejects and archives books without deleting content owned by the server', async () => {
    prisma.book.updateMany.mockResolvedValue({ count: 1 });
    prisma.book.findUniqueOrThrow.mockResolvedValue(
      createPersistedBookFixture({
        authorAccountId: AUTHOR_ID,
        status: 'PUBLISHED',
        moderationStatus: 'REJECTED',
      }) as never,
    );

    const rejected = await repository.applyDecision({
      bookId: BOOK_ID,
      moderatorAccountId: MODERATOR_ID,
      action: 'reject',
      note: 'Conteúdo impróprio.',
    });
    expect(rejected.status).toBe('applied');
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });
});
