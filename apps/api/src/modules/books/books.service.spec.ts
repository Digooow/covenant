import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  BOOK_FIXTURE_ACCOUNT_ID as ACCOUNT_ID,
  BOOK_FIXTURE_BOOK_ID as BOOK_ID,
  BOOK_FIXTURE_CHARACTER_ID as CHARACTER_ID,
  InMemoryBookContentStorage,
  createPersistedBookFixture,
  sha256Of,
} from '../../testing/book-fixtures.helper';
import type { BookModerationRepository } from './book-moderation.repository';
import type { BookRepository } from './book.repository';
import { BooksService } from './books.service';

const DRAFT_TEXT = 'Era uma vez um vale silencioso.';

function createRepositoryMock() {
  return {
    findPublishedPage: jest.fn(),
    findAuthorPage: jest.fn(),
    findReadable: jest.fn(),
    findDraftState: jest
      .fn()
      .mockResolvedValue({ status: 'DRAFT', revision: 1 }),
    createDraft: jest.fn(),
    updateDraft: jest.fn(),
    signDraft: jest.fn(),
    publishSigned: jest.fn(),
    deleteDraft: jest.fn(),
  };
}

describe('BooksService', () => {
  let repository: ReturnType<typeof createRepositoryMock>;
  let moderationRepository: { reportPublishedBook: jest.Mock };
  let storage: InMemoryBookContentStorage;
  let logger: { warn: jest.Mock };
  let service: BooksService;

  beforeEach(() => {
    repository = createRepositoryMock();
    moderationRepository = { reportPublishedBook: jest.fn() };
    storage = new InMemoryBookContentStorage();
    logger = { warn: jest.fn() };
    service = new BooksService(
      repository as unknown as BookRepository,
      storage,
      logger as unknown as StructuredLoggerService,
      moderationRepository as unknown as BookModerationRepository,
    );
  });

  it('stores normalized draft content in object storage before persisting metadata', async () => {
    repository.createDraft.mockImplementation(
      (params: { bookId: string; contentKey: string; contentSha256: string }) =>
        Promise.resolve({
          status: 'applied',
          book: createPersistedBookFixture({
            id: params.bookId,
            contentKey: params.contentKey,
            contentSha256: params.contentSha256,
          }),
        }),
    );

    const detail = await service.createDraft(ACCOUNT_ID, {
      title: '  Crônica   do Vale ',
      content: `${DRAFT_TEXT}  \r\n`,
    });

    const [[params]] = repository.createDraft.mock.calls as [
      [{ title: string; contentKey: string; wordCount: number }],
    ];
    expect(params.title).toBe('Crônica do Vale');
    expect(params.wordCount).toBe(6);
    expect(storage.objects.get(params.contentKey)).toBe(DRAFT_TEXT);
    expect(detail.content).toBe(DRAFT_TEXT);
    expect(detail.isOwner).toBe(true);
  });

  it('removes the uploaded object when draft persistence fails', async () => {
    repository.createDraft.mockRejectedValue(new Error('DB offline'));

    await expect(
      service.createDraft(ACCOUNT_ID, { title: 'Título', content: DRAFT_TEXT }),
    ).rejects.toThrow('DB offline');
    expect(storage.objects.size).toBe(0);
  });

  it('rejects updateDraft before uploading to S3 when pre-validation fails', async () => {
    const writeSpy = jest.spyOn(storage, 'writeContent');
    repository.findDraftState
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'PUBLISHED', revision: 1 })
      .mockResolvedValueOnce({ status: 'DRAFT', revision: 3 });
    const updateBody = {
      title: 'Título',
      content: DRAFT_TEXT,
      expectedRevision: 1,
    };
    await expect(
      service.updateDraft(ACCOUNT_ID, BOOK_ID, updateBody),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.updateDraft(ACCOUNT_ID, BOOK_ID, updateBody),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.updateDraft(ACCOUNT_ID, BOOK_ID, updateBody),
    ).rejects.toThrow(/revisão atual 3/);

    expect(writeSpy).not.toHaveBeenCalled();
    expect(storage.objects.size).toBe(0);
  });

  it('swaps revisions on update and discards the replaced object', async () => {
    const previousKey = `books/${BOOK_ID}/rev-1-old.md`;
    storage.objects.set(previousKey, DRAFT_TEXT);
    repository.updateDraft.mockImplementation(
      (params: { contentKey: string; contentSha256: string }) =>
        Promise.resolve({
          status: 'applied',
          book: createPersistedBookFixture({
            revision: 2,
            contentKey: params.contentKey,
            contentSha256: params.contentSha256,
          }),
          replacedContentKey: previousKey,
        }),
    );

    const detail = await service.updateDraft(ACCOUNT_ID, BOOK_ID, {
      title: 'Crônica do Vale',
      content: 'Capítulo dois começa ao amanhecer.',
      expectedRevision: 1,
    });

    expect(detail.revision).toBe(2);
    expect(storage.objects.has(previousKey)).toBe(false);
    expect([...storage.objects.keys()][0]).toMatch(
      new RegExp(String.raw`^books/${BOOK_ID}/rev-2-`),
    );
  });

  it('maps revision conflicts and keeps storage clean', async () => {
    repository.findDraftState.mockResolvedValueOnce({
      status: 'DRAFT',
      revision: 2,
    });
    repository.updateDraft.mockResolvedValue({
      status: 'revision_conflict',
      currentRevision: 4,
    });

    await expect(
      service.updateDraft(ACCOUNT_ID, BOOK_ID, {
        title: 'Crônica do Vale',
        content: DRAFT_TEXT,
        expectedRevision: 2,
      }),
    ).rejects.toThrow(/revisão atual 4/);
    expect(storage.objects.size).toBe(0);
  });

  it('signs and publishes books, returning verified content', async () => {
    const book = createPersistedBookFixture();
    storage.objects.set(book.contentKey, DRAFT_TEXT);
    const signed = createPersistedBookFixture({
      status: 'SIGNED',
      authorCharacterName: 'Lyra Norte',
      signedAt: new Date('2026-12-05T12:05:00.000Z'),
    });
    repository.signDraft.mockResolvedValue({ status: 'applied', book: signed });
    repository.publishSigned.mockResolvedValue({
      status: 'applied',
      book: { ...signed, status: 'PUBLISHED', publishedAt: new Date() },
    });

    const signedDetail = await service.signDraft(ACCOUNT_ID, BOOK_ID, {
      characterId: CHARACTER_ID,
    });
    const published = await service.publishBook(ACCOUNT_ID, BOOK_ID);

    expect(signedDetail.authorCharacterName).toBe('Lyra Norte');
    expect(published.status).toBe('PUBLISHED');
    expect(published.content).toBe(DRAFT_TEXT);
  });

  it.each([
    [{ status: 'not_found' }, NotFoundException],
    [{ status: 'character_not_found' }, NotFoundException],
    [
      { status: 'invalid_state', currentStatus: 'PUBLISHED' },
      ConflictException,
    ],
  ])('maps sign outcome %o to an HTTP error', async (outcome, errorType) => {
    repository.signDraft.mockResolvedValue(outcome);
    await expect(
      service.signDraft(ACCOUNT_ID, BOOK_ID, { characterId: CHARACTER_ID }),
    ).rejects.toThrow(errorType);
  });

  it('rejects reads when stored content does not match the recorded hash', async () => {
    const book = createPersistedBookFixture({ contentSha256: sha256Of('x') });
    storage.objects.set(book.contentKey, DRAFT_TEXT);
    repository.findReadable.mockResolvedValue(book);

    await expect(service.getBook(ACCOUNT_ID, BOOK_ID)).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('returns 404 for books the viewer cannot read and passes moderator role', async () => {
    repository.findReadable.mockResolvedValue(null);
    await expect(service.getBook(ACCOUNT_ID, BOOK_ID)).rejects.toThrow(
      NotFoundException,
    );
    expect(repository.findReadable).toHaveBeenLastCalledWith(
      BOOK_ID,
      ACCOUNT_ID,
      false,
    );

    await expect(
      service.getBook(ACCOUNT_ID, BOOK_ID, 'MODERATOR'),
    ).rejects.toThrow(NotFoundException);
    expect(repository.findReadable).toHaveBeenLastCalledWith(
      BOOK_ID,
      ACCOUNT_ID,
      true,
    );
  });

  it('records one report per player and refuses the author', async () => {
    const input = { reason: 'Conteúdo impróprio na página.' };
    moderationRepository.reportPublishedBook.mockResolvedValueOnce({
      status: 'not_found',
    });
    await expect(
      service.reportBook(ACCOUNT_ID, BOOK_ID, input),
    ).rejects.toThrow(NotFoundException);

    moderationRepository.reportPublishedBook.mockResolvedValueOnce({
      status: 'own_book',
    });
    await expect(
      service.reportBook(ACCOUNT_ID, BOOK_ID, input),
    ).rejects.toThrow(ForbiddenException);

    moderationRepository.reportPublishedBook.mockResolvedValueOnce({
      status: 'applied',
    });
    const first = await service.reportBook(ACCOUNT_ID, BOOK_ID, input);
    expect(first.message).toContain('Denúncia');
    expect(moderationRepository.reportPublishedBook).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bookId: BOOK_ID,
        reporterAccountId: ACCOUNT_ID,
        reason: input.reason,
      }),
    );

    moderationRepository.reportPublishedBook.mockResolvedValueOnce({
      status: 'duplicate',
    });
    const again = await service.reportBook(ACCOUNT_ID, BOOK_ID, input);
    expect(again.message).toContain('já denunciou');
  });

  it('discards drafts and logs storage cleanup failures without failing', async () => {
    const book = createPersistedBookFixture();
    repository.deleteDraft.mockResolvedValue({
      status: 'applied',
      book,
      replacedContentKey: book.contentKey,
    });
    jest
      .spyOn(storage, 'removeContent')
      .mockRejectedValue(new Error('S3 offline'));

    await expect(
      service.discardDraft(ACCOUNT_ID, BOOK_ID),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('lists library and authored pages with viewer ownership flags', async () => {
    const page = {
      items: [createPersistedBookFixture({ authorAccountId: 'someone-else' })],
      total: 1,
    };
    repository.findPublishedPage.mockResolvedValue(page);
    repository.findAuthorPage.mockResolvedValue({
      items: [createPersistedBookFixture()],
      total: 1,
    });

    const library = await service.listLibrary(ACCOUNT_ID, {
      limit: 12,
      offset: 0,
    });
    const mine = await service.listAuthored(ACCOUNT_ID, {
      limit: 12,
      offset: 0,
    });

    expect(library.items[0]?.isOwner).toBe(false);
    expect(mine.items[0]?.isOwner).toBe(true);
    expect(repository.findAuthorPage).toHaveBeenCalledWith(ACCOUNT_ID, {
      limit: 12,
      offset: 0,
    });
  });
});
