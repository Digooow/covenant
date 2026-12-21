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

  it('pages only published and moderator-approved books, newest first', async () => {
    prisma.book.findMany.mockResolvedValue([]);
    prisma.book.count.mockResolvedValue(0);

    await repository.findPublishedPage({ limit: 5, offset: 10 });

    expect(prisma.book.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', moderationStatus: 'APPROVED' },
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

  it('only reads approved published books, own books, or submitted books for moderators', async () => {
    prisma.book.findFirst.mockResolvedValue(null);
    await repository.findReadable(BOOK_ID, ACCOUNT_ID);
    expect(prisma.book.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: BOOK_ID,
          OR: [
            { status: 'PUBLISHED', moderationStatus: 'APPROVED' },
            { authorAccountId: ACCOUNT_ID },
          ],
        },
      }),
    );

    await repository.findReadable(BOOK_ID, ACCOUNT_ID, true);
    expect(prisma.book.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          id: BOOK_ID,
          OR: [
            { status: 'PUBLISHED', moderationStatus: 'APPROVED' },
            { authorAccountId: ACCOUNT_ID },
            { status: 'PUBLISHED' },
          ],
        },
      }),
    );
  });

  it('creates drafts without an artificial per-account limit or row lock', async () => {
    prisma.book.create.mockResolvedValue(createPersistedBookFixture() as never);
    const result = await repository.createDraft({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
      ...SNAPSHOT,
    });
    expect(result.status).toBe('applied');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.book.count).not.toHaveBeenCalled();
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

  it('submits signed books into PENDING_REVIEW without broadcasting before moderation approval', async () => {
    prisma.book.updateMany.mockResolvedValue({ count: 1 });
    prisma.book.findUniqueOrThrow.mockResolvedValue(
      createPersistedBookFixture({
        status: 'PUBLISHED',
        moderationStatus: 'PENDING_REVIEW',
        authorCharacterName: 'Lyra Norte',
        title: 'Crônicas do Alvor',
      }) as never,
    );

    const result = await repository.publishSigned({
      bookId: BOOK_ID,
      accountId: ACCOUNT_ID,
    });

    expect(result.status).toBe('applied');
    expect(prisma.book.updateMany).toHaveBeenCalledWith({
      where: { id: BOOK_ID, authorAccountId: ACCOUNT_ID, status: 'SIGNED' },
      data: {
        status: 'PUBLISHED',
        moderationStatus: 'PENDING_REVIEW',
        publishedAt: null,
      },
    });
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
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
