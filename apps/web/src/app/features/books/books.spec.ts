import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { provideRouter } from '@angular/router';
import type { BookDetail, BookListResponse } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { BookEditorPageComponent } from './book-editor-page.component';
import { BookReaderPageComponent } from './book-reader-page.component';
import { BooksLibraryPageComponent } from './books-library-page.component';
import { splitBookParagraphs } from './services/book-display.util';
import { BooksStore } from './services/books.store';

@Component({ template: '' })
class RouteStubComponent {}

const BOOK_ID = '770e8400-e29b-41d4-a716-446655440000';
const NOW = '2026-12-05T12:00:00.000Z';

function makeBook(overrides?: Partial<BookDetail>): BookDetail {
  return {
    bookId: BOOK_ID,
    title: 'Crônica do Vale',
    status: 'DRAFT',
    moderationStatus: 'NOT_SUBMITTED',
    moderationNote: null,
    reportCount: 0,
    excerpt: 'Era uma vez um vale silencioso.',
    wordCount: 6,
    revision: 1,
    authorCharacterName: null,
    isOwner: true,
    signedAt: null,
    publishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    content: 'Era uma vez um vale silencioso.\n\nFim.',
    contentSha256: 'a'.repeat(64),
    ...overrides,
  };
}

function makePage(items: readonly BookDetail[]): BookListResponse {
  return { items: [...items], total: items.length, limit: 12, offset: 0 };
}

function signIn(httpMock: HttpTestingController): void {
  TestBed.inject(AuthStore).login({ email: 'kael@covenant.dev', password: 'Password1234!' });
  httpMock.expectOne('/api/v1/auth/login').flush({
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture(),
  });
}

describe('Books feature', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: RouteStubComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    signIn(httpMock);
  });

  it('splits paragraphs on blank lines only', () => {
    expect(splitBookParagraphs('Linha 1\nLinha 2\n\n\nOutro')).toEqual([
      'Linha 1\nLinha 2',
      'Outro',
    ]);
  });

  it('loads the public library and switches to the authored shelf', () => {
    const fixture = TestBed.createComponent(BooksLibraryPageComponent);
    fixture.detectChanges();

    httpMock
      .expectOne((req) => req.url === '/api/v1/books')
      .flush(
        makePage([makeBook({ status: 'PUBLISHED', moderationStatus: 'APPROVED', isOwner: false })]),
      );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Crônica do Vale');

    fixture.componentInstance.selectScope('mine');
    httpMock.expectOne((req) => req.url === '/api/v1/books/mine').flush(makePage([]));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sua estante está vazia');
  });

  it('renders a signed book for its owner and publishes it', async () => {
    const fixture = TestBed.createComponent(BookReaderPageComponent);
    fixture.componentRef.setInput('bookId', BOOK_ID);
    fixture.detectChanges();

    httpMock
      .expectOne(`/api/v1/books/${BOOK_ID}`)
      .flush(makeBook({ status: 'SIGNED', authorCharacterName: 'Lyra Norte', signedAt: NOW }));
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('— Lyra Norte');
    expect(fixture.componentInstance.paragraphs()).toHaveLength(2);
    expect(fixture.componentInstance.canPublish()).toBe(true);

    fixture.componentInstance.publish();
    const publishReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}/publish`);
    expect(publishReq.request.method).toBe('POST');
    publishReq.flush(
      makeBook({
        status: 'PUBLISHED',
        moderationStatus: 'PENDING_REVIEW',
        signedAt: NOW,
        publishedAt: null,
      }),
    );
    await fixture.whenStable();
    expect(TestBed.inject(BooksStore).activeBook()?.status).toBe('PUBLISHED');
    expect(TestBed.inject(BooksStore).activeBook()?.moderationStatus).toBe('PENDING_REVIEW');
  });

  it('allows readers to report approved published books owned by another account', async () => {
    const fixture = TestBed.createComponent(BookReaderPageComponent);
    fixture.componentRef.setInput('bookId', BOOK_ID);
    fixture.detectChanges();

    httpMock.expectOne(`/api/v1/books/${BOOK_ID}`).flush(
      makeBook({
        status: 'PUBLISHED',
        moderationStatus: 'APPROVED',
        isOwner: false,
        authorCharacterName: 'Lyra Norte',
        publishedAt: NOW,
      }),
    );
    fixture.detectChanges();
    expect(fixture.componentInstance.canReport()).toBe(true);

    fixture.componentInstance.reportReason.set('Possível spam externo encontrado.');
    const submitting = fixture.componentInstance.submitReport();
    const reportReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}/report`);
    expect(reportReq.request.method).toBe('POST');
    reportReq.flush({ message: 'Denúncia registrada para análise da moderação.' });
    await submitting;
    expect(fixture.componentInstance.reportFeedback()).toContain('Denúncia');
  });

  it('creates a draft, then saves a new revision with optimistic locking', async () => {
    const fixture = TestBed.createComponent(BookEditorPageComponent);
    const editor = fixture.componentInstance;
    fixture.detectChanges();
    expect(editor.validationMessage()).not.toBeNull();

    editor.title.set('Crônica do Vale');
    editor.content.set('Era uma vez um vale silencioso.');
    expect(editor.wordCount()).toBe(6);
    const creating = editor.save();
    const createReq = httpMock.expectOne('/api/v1/books');
    expect(createReq.request.body).toEqual({
      title: 'Crônica do Vale',
      content: 'Era uma vez um vale silencioso.',
    });
    createReq.flush(makeBook({ content: 'Era uma vez um vale silencioso.' }));
    await creating;
    expect(editor.hasUnsavedChanges()).toBe(false);

    editor.content.set('Era uma vez um vale silencioso e antigo.');
    const updating = editor.save();
    const updateReq = httpMock.expectOne(`/api/v1/books/${BOOK_ID}`);
    expect(updateReq.request.method).toBe('PUT');
    expect(updateReq.request.body).toMatchObject({ expectedRevision: 1 });
    updateReq.flush(
      { message: 'O rascunho foi alterado em outra sessão.' },
      { status: 409, statusText: 'Conflict' },
    );
    await updating;
    expect(TestBed.inject(BooksStore).mutationError()).toContain('outra sessão');
  });
});
