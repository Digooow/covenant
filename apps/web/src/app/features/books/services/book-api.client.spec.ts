import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { BookApiClient } from './book-api.client';

const BOOK_ID = '550e8400-e29b-41d4-a716-446655440123';
const NOW = '2026-12-20T12:00:00.000Z';

function sampleBookDetail() {
  return {
    bookId: BOOK_ID,
    title: 'Crônica do Norte',
    status: 'DRAFT' as const,
    moderationStatus: 'NOT_SUBMITTED' as const,
    moderationNote: null,
    reportCount: 0,
    excerpt: 'Era uma vez...',
    wordCount: 3,
    revision: 1,
    authorCharacterName: null,
    isOwner: true,
    signedAt: null,
    publishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    content: 'Era uma vez...',
    contentSha256: 'a'.repeat(64),
  };
}

describe('BookApiClient', () => {
  let client: BookApiClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    client = TestBed.inject(BookApiClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('routes library and mine list queries with pagination params', async () => {
    const detail = sampleBookDetail();
    const summary = {
      bookId: detail.bookId,
      title: detail.title,
      status: detail.status,
      moderationStatus: detail.moderationStatus,
      moderationNote: detail.moderationNote,
      reportCount: detail.reportCount,
      excerpt: detail.excerpt,
      wordCount: detail.wordCount,
      revision: detail.revision,
      authorCharacterName: detail.authorCharacterName,
      isOwner: detail.isOwner,
      signedAt: detail.signedAt,
      publishedAt: detail.publishedAt,
      createdAt: detail.createdAt,
      updatedAt: detail.updatedAt,
    };
    const libPromise = firstValueFrom(client.listBooks('library', 12, 0));
    httpMock
      .expectOne('/api/v1/books?limit=12&offset=0')
      .flush({ items: [summary], total: 1, limit: 12, offset: 0 });
    await expect(libPromise).resolves.toMatchObject({ total: 1 });

    const minePromise = firstValueFrom(client.listBooks('mine', 5, 10));
    httpMock
      .expectOne('/api/v1/books/mine?limit=5&offset=10')
      .flush({ items: [], total: 0, limit: 5, offset: 10 });
    await expect(minePromise).resolves.toMatchObject({ total: 0 });
  });

  it('supports get, create, update, sign, publish, and discard endpoints', async () => {
    const detail = sampleBookDetail();

    const getP = firstValueFrom(client.getBook('a/b'));
    httpMock.expectOne('/api/v1/books/a%2Fb').flush(detail);
    await expect(getP).resolves.toMatchObject({ bookId: BOOK_ID });

    const createP = firstValueFrom(client.createDraft({ title: 'T', content: 'Corpo' }));
    const createReq = httpMock.expectOne('/api/v1/books');
    expect(createReq.request.method).toBe('POST');
    createReq.flush(detail);
    await createP;

    const updateP = firstValueFrom(
      client.updateDraft(BOOK_ID, { title: 'T2', content: 'Corpo 2', expectedRevision: 1 }),
    );
    const updateReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}`);
    expect(updateReq.request.method).toBe('PUT');
    updateReq.flush(detail);
    await updateP;

    const signP = firstValueFrom(
      client.signDraft(BOOK_ID, { characterId: '660e8400-e29b-41d4-a716-446655440000' }),
    );
    const signReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}/sign`);
    expect(signReq.request.method).toBe('POST');
    signReq.flush(detail);
    await signP;

    const pubP = firstValueFrom(client.publishBook(BOOK_ID));
    const pubReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}/publish`);
    expect(pubReq.request.method).toBe('POST');
    pubReq.flush(detail);
    await pubP;

    const delP = firstValueFrom(client.discardDraft(BOOK_ID));
    const delReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}`);
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
    await delP;

    const reportP = firstValueFrom(
      client.reportBook(BOOK_ID, { reason: 'Conteúdo impróprio reportado.' }),
    );
    const reportReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}/report`);
    expect(reportReq.request.method).toBe('POST');
    reportReq.flush({ message: 'Denúncia registrada para análise da moderação.' });
    await expect(reportP).resolves.toMatchObject({
      message: 'Denúncia registrada para análise da moderação.',
    });

    const queueP = firstValueFrom(client.listModerationQueue(12, 0));
    const queueReq = httpMock.expectOne('/api/v1/books/moderation/queue?limit=12&offset=0');
    expect(queueReq.request.method).toBe('GET');
    queueReq.flush({ items: [], total: 0, limit: 12, offset: 0 });
    await expect(queueP).resolves.toMatchObject({ total: 0 });

    const modP = firstValueFrom(
      client.moderateBook(BOOK_ID, { action: 'approve', note: 'Revisado' }),
    );
    const modReq = httpMock.expectOne(`/api/v1/books/moderation/${BOOK_ID}`);
    expect(modReq.request.method).toBe('POST');
    expect(modReq.request.body).toEqual({ action: 'approve', note: 'Revisado' });
    modReq.flush(detail);
    await expect(modP).resolves.toMatchObject({ bookId: BOOK_ID });
  });

  it('rejects invalid book detail payloads via Zod', async () => {
    const promise = firstValueFrom(client.getBook(BOOK_ID));
    httpMock.expectOne(`/api/v1/books/${BOOK_ID}`).flush({ bookId: 'bad-uuid' });
    await expect(promise).rejects.toThrow();
  });
});
