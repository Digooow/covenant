import { BOOK_MAX_DRAFTS_PER_ACCOUNT } from '@covenant/shared';
import {
  BOOK_FIXTURE_ACCOUNT_ID as ACCOUNT_ID,
  BOOK_FIXTURE_BOOK_ID as BOOK_ID,
  BOOK_FIXTURE_CHARACTER_ID as CHARACTER_ID,
  createPersistedBookFixture,
} from '../../testing/book-fixtures.helper';
import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import { BookRepository } from './book.repository';

const SNAPSHOT = {
  title: 'Crônica do Vale',
  contentKey: `books/${BOOK_ID}/rev-2-n.md`,
  contentSha256: 'a'.repeat(64),
  contentLength: 31,
  wordCount: 6,
  excerpt: 'Era uma vez um vale silencioso.',
};

function mockTransactions(prisma: DeepPrismaMock): void {
  const txFn = prisma.$transaction as unknown as jest.Mock;
  txFn.mockImplementation((arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: DeepPrismaMock) => Promise<unknown>)(prisma);
    }
    return Promise.all(arg as Promise<unknown>[]);
  });
}

describe('BookRepository', () => {
  let prisma: DeepPrismaMock;
  let repository: BookRepository;

  beforeEach(() => {
    prisma = createDeepPrismaMock();
    mockTransactions(prisma);
    repository = new BookRepository(prisma);
  });

  it('pages only published books, newest first', async () => {
    prisma.book.findMany.mockResolvedValue([]);
    prisma.book.count.mockResolvedValue(0);

    await repository.findPublishedPage({ limit: 5, offset: 10 });

    expect(prisma.book.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED' },
        take: 5,
        skip: 10,
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      }),
    );
  });

  it('pages the author shelf by account', async () => {
    prisma.book.findMany.mockResolvedValue([
      createPersistedBookFixture(),
    ] as never);
    prisma.book.count.mockResolvedValue(1);

    const page = await repository.findAuthorPage(ACCOUNT_ID, {
      limit: 12,
      offset: 0,
    });

    expect(page.total).toBe(1);
    expect(prisma.book.count).toHaveBeenCalledWith({
      where: { authorAccountId: ACCOUNT_ID },
    });
  });

  it('only reads published books or books owned by the viewer', async () => {
    prisma.book.findFirst.mockResolvedValue(null);
    await repository.findReadable(BOOK_ID, ACCOUNT_ID);
    expect(prisma.book.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: BOOK_ID,
          OR: [{ status: 'PUBLISHED' }, { authorAccountId: ACCOUNT_ID }],
        },
      }),
    );
  });

  it('refuses new drafts above the per-account limit', async () => {
    prisma.book.count.mockResolvedValue(BOOK_MAX_DRAFTS_PER_ACCOUNT);
    const result = await repository.createDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      ...SNAPSHOT,
    });
    expect(result).toEqual({ status: 'limit_reached' });
    expect(prisma.book.create).not.toHaveBeenCalled();
  });

  it('locks the account row before counting drafts', async () => {
    const order: string[] = [];
    prisma.$queryRaw.mockImplementation((() => {
      order.push('lock');
      return Promise.resolve([{ id: ACCOUNT_ID }]);
    }) as never);
    prisma.book.count.mockImplementation((() => {
      order.push('count');
      return Promise.resolve(0);
    }) as never);
    prisma.book.create.mockResolvedValue(createPersistedBookFixture() as never);

    await repository.createDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      ...SNAPSHOT,
    });

    const [strings, lockedId] = prisma.$queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      string,
    ];
    expect(strings.join('?')).toContain('FOR UPDATE');
    expect(lockedId).toBe(ACCOUNT_ID);
    expect(order).toEqual(['lock', 'count']);
  });

  it('creates drafts inside the limit', async () => {
    prisma.book.count.mockResolvedValue(0);
    prisma.book.create.mockResolvedValue(createPersistedBookFixture() as never);
    const result = await repository.createDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      ...SNAPSHOT,
    });
    expect(result.status).toBe('applied');
  });

  it('updates drafts with an optimistic revision guard', async () => {
    prisma.book.findFirst.mockResolvedValue({ contentKey: 'old-key' } as never);
    prisma.book.updateMany.mockResolvedValue({ count: 1 });
    prisma.book.findUniqueOrThrow.mockResolvedValue(
      createPersistedBookFixture({ revision: 2 }) as never,
    );

    const result = await repository.updateDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      expectedRevision: 1,
      ...SNAPSHOT,
    });

    expect(prisma.book.updateMany).toHaveBeenCalledWith({
      where: {
        id: BOOK_ID,
        authorAccountId: ACCOUNT_ID,
        status: 'DRAFT',
        revision: 1,
      },
      data: { ...SNAPSHOT, revision: { increment: 1 } },
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 'applied',
        replacedContentKey: 'old-key',
      }),
    );
  });

  it('reports revision conflicts and invalid states on missed updates', async () => {
    prisma.book.updateMany.mockResolvedValue({ count: 0 });
    prisma.book.findFirst
      .mockResolvedValueOnce({ contentKey: 'k' } as never)
      .mockResolvedValueOnce({ status: 'DRAFT', revision: 3 } as never)
      .mockResolvedValueOnce({ contentKey: 'k' } as never)
      .mockResolvedValueOnce({ status: 'PUBLISHED', revision: 3 } as never);
    const params = {
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      expectedRevision: 1,
      ...SNAPSHOT,
    };

    expect(await repository.updateDraft(params)).toEqual({
      status: 'revision_conflict',
      currentRevision: 3,
    });
    expect(await repository.updateDraft(params)).toEqual({
      status: 'invalid_state',
      currentStatus: 'PUBLISHED',
    });
  });

  it('signs with a character owned by the same account', async () => {
    prisma.character.findFirst.mockResolvedValue({
      id: CHARACTER_ID,
      name: 'Lyra Norte',
    } as never);
    prisma.book.updateMany.mockResolvedValue({ count: 1 });
    prisma.book.findUniqueOrThrow.mockResolvedValue(
      createPersistedBookFixture({ status: 'SIGNED' }) as never,
    );

    const result = await repository.signDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      characterId: CHARACTER_ID,
    });

    expect(result.status).toBe('applied');
    expect(prisma.book.updateMany).toHaveBeenCalledWith({
      where: { id: BOOK_ID, authorAccountId: ACCOUNT_ID, status: 'DRAFT' },
      data: expect.objectContaining({
        status: 'SIGNED',
        authorCharacterId: CHARACTER_ID,
        authorCharacterName: 'Lyra Norte',
      }) as unknown,
    });
  });

  it('rejects signatures with characters from other accounts', async () => {
    prisma.character.findFirst.mockResolvedValue(null);
    const result = await repository.signDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      characterId: CHARACTER_ID,
    });
    expect(result).toEqual({ status: 'character_not_found' });
  });

  it('only publishes signed books', async () => {
    prisma.book.updateMany.mockResolvedValue({ count: 0 });
    prisma.book.findFirst.mockResolvedValue({
      status: 'DRAFT',
      revision: 1,
    } as never);

    const result = await repository.publishSigned({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
    });

    expect(result).toEqual({ status: 'invalid_state', currentStatus: 'DRAFT' });
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('publishes signed books and enqueues book.published Outbox event', async () => {
    prisma.book.updateMany.mockResolvedValue({ count: 1 });
    prisma.book.findUniqueOrThrow.mockResolvedValue(
      createPersistedBookFixture({
        status: 'PUBLISHED',
        authorCharacterName: 'Lyra Norte',
        title: 'Crônicas do Alvor',
      }) as never,
    );
    prisma.account.findUnique.mockResolvedValue({
      username: 'kaelnorte',
    } as never);
    prisma.outboxEvent.create.mockResolvedValue({} as never);

    const result = await repository.publishSigned({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
    });

    expect(result.status).toBe('applied');
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        aggregateType: 'Book',
        aggregateId: BOOK_ID,
        eventType: 'covenant.world.events.v1',
        payload: expect.objectContaining({
          eventType: 'book.published',
          username: 'kaelnorte',
        }) as unknown,
      }) as unknown,
    });
  });

  it('deletes drafts and returns the content key to clean up', async () => {
    const draft = createPersistedBookFixture();
    prisma.book.findFirst.mockResolvedValue(draft as never);
    prisma.book.deleteMany.mockResolvedValue({ count: 1 });

    const result = await repository.deleteDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
    });

    expect(prisma.book.deleteMany).toHaveBeenCalledWith({
      where: { id: BOOK_ID, authorAccountId: ACCOUNT_ID, status: 'DRAFT' },
    });
    expect(prisma.book.delete).not.toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({ replacedContentKey: draft.contentKey }),
    );
  });

  it('keeps a book that was signed between the read and the delete', async () => {
    prisma.book.findFirst
      .mockResolvedValueOnce(createPersistedBookFixture() as never)
      .mockResolvedValue({
        ...createPersistedBookFixture(),
        status: 'SIGNED',
      } as never);
    prisma.book.deleteMany.mockResolvedValue({ count: 0 });

    const result = await repository.deleteDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
    });

    expect(result.status).not.toBe('applied');
    expect(prisma.book.delete).not.toHaveBeenCalled();
  });

  it('returns not_found when deleting a missing book', async () => {
    prisma.book.findFirst.mockResolvedValue(null);
    const result = await repository.deleteDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
    });
    expect(result).toEqual({ status: 'not_found' });
  });
});
