import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AccountRole, BookDetail, BookListResponse, BookSummary } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { BooksLibraryPageComponent } from './books-library-page.component';
import { BooksModerationPageComponent } from './books-moderation-page.component';
import { BookModerationStore } from './services/book-moderation.store';

@Component({ template: '' })
class RouteStubComponent {}

const BOOK_ID_1 = '880e8400-e29b-41d4-a716-446655440001';
const BOOK_ID_2 = '880e8400-e29b-41d4-a716-446655440002';
const NOW = '2026-12-22T12:00:00.000Z';

function makeSummary(overrides?: Partial<BookSummary>): BookSummary {
  return {
    bookId: BOOK_ID_1,
    title: 'Crônica Pendente',
    status: 'PUBLISHED',
    moderationStatus: 'PENDING_REVIEW',
    moderationNote: null,
    reportCount: 2,
    excerpt: 'Trecho aguardando revisão da moderação.',
    wordCount: 42,
    revision: 1,
    authorCharacterName: 'Lyra Norte',
    isOwner: false,
    signedAt: NOW,
    publishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeDetail(overrides?: Partial<BookDetail>): BookDetail {
  return {
    ...makeSummary(overrides),
    content: 'Trecho aguardando revisão da moderação.',
    contentSha256: 'b'.repeat(64),
    ...overrides,
  };
}

function makePage(
  items: readonly BookSummary[],
  total = items.length,
  offset = 0,
): BookListResponse {
  return { items: [...items], total, limit: 12, offset };
}

function signInAs(httpMock: HttpTestingController, role: AccountRole): void {
  TestBed.inject(AuthStore).login({ email: 'mod@covenant.dev', password: 'Password1234!' });
  httpMock.expectOne('/api/v1/auth/login').flush({
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture({ role }),
  });
}

describe('Books moderation feature', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: RouteStubComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        BookModerationStore,
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('shows moderation link in library only for MODERATOR and ADMIN', () => {
    signInAs(httpMock, 'PLAYER');
    const playerFixture = TestBed.createComponent(BooksLibraryPageComponent);
    playerFixture.detectChanges();
    httpMock.expectOne((req) => req.url === '/api/v1/books').flush(makePage([]));
    playerFixture.detectChanges();
    expect(playerFixture.nativeElement.textContent).not.toContain('Moderação');

    signInAs(httpMock, 'MODERATOR');
    const modFixture = TestBed.createComponent(BooksLibraryPageComponent);
    modFixture.detectChanges();
    httpMock.expectOne((req) => req.url === '/api/v1/books').flush(makePage([]));
    modFixture.detectChanges();
    expect(modFixture.nativeElement.textContent).toContain('Moderação');
  });

  it('recovers empty page when offset > 0 and prevents duplicate moderation requests', async () => {
    signInAs(httpMock, 'MODERATOR');
    const store = TestBed.inject(BookModerationStore);

    store.loadQueue(12);
    httpMock
      .expectOne('/api/v1/books/moderation/queue?limit=12&offset=12')
      .flush(makePage([], 5, 12));
    httpMock
      .expectOne('/api/v1/books/moderation/queue?limit=12&offset=0')
      .flush(makePage([makeSummary()], 1, 0));
    expect(store.offset()).toBe(0);
    expect(store.page()?.items).toHaveLength(1);

    const first = store.moderate(BOOK_ID_1, 'approve', '  Ok  ');
    const duplicate = await store.moderate(BOOK_ID_1, 'reject');
    expect(duplicate).toBe(false);

    const req = httpMock.expectOne(`/api/v1/books/moderation/${BOOK_ID_1}`);
    expect(req.request.body).toEqual({ action: 'approve', note: 'Ok' });
    req.flush(makeDetail({ moderationStatus: 'APPROVED', reportCount: 0 }));
    await expect(first).resolves.toBe(true);
    expect(store.page()?.items).toHaveLength(0);
    expect(store.feedback()).toContain('aprovado');
  });

  it('surfaces human Portuguese messages for 404 and 409 moderation conflicts', async () => {
    signInAs(httpMock, 'ADMIN');
    const store = TestBed.inject(BookModerationStore);
    store.loadQueue(0);
    httpMock
      .expectOne('/api/v1/books/moderation/queue?limit=12&offset=0')
      .flush(makePage([makeSummary({ bookId: BOOK_ID_2 })], 1, 0));

    const conflictP = store.moderate(BOOK_ID_2, 'reject');
    httpMock
      .expectOne(`/api/v1/books/moderation/${BOOK_ID_2}`)
      .flush({}, { status: 409, statusText: 'Conflict' });
    await expect(conflictP).resolves.toBe(false);
    expect(store.actionError()).toContain('elegível');

    const missingP = store.moderate(BOOK_ID_2, 'archive');
    httpMock
      .expectOne(`/api/v1/books/moderation/${BOOK_ID_2}`)
      .flush({}, { status: 404, statusText: 'Not Found' });
    await expect(missingP).resolves.toBe(false);
    expect(store.actionError()).toContain('não foi encontrado');
  });

  it('renders loading, error with retry, empty state, and confirms archive action', async () => {
    signInAs(httpMock, 'ADMIN');
    const fixture = TestBed.createComponent(BooksModerationPageComponent);
    fixture.detectChanges();

    httpMock
      .expectOne('/api/v1/books/moderation/queue?limit=12&offset=0')
      .flush({}, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Tentar novamente');

    const pageStore = fixture.componentInstance.store;
    pageStore.loadQueue();
    httpMock
      .expectOne('/api/v1/books/moderation/queue?limit=12&offset=0')
      .flush(makePage([], 0, 0));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nenhum livro aguardando moderação.');

    pageStore.loadQueue();
    httpMock
      .expectOne('/api/v1/books/moderation/queue?limit=12&offset=0')
      .flush(makePage([makeSummary({ authorCharacterName: null })], 1, 0));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Autor removido');

    const dialogEl = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialogEl.showModal = () => {
      dialogEl.setAttribute('open', '');
    };
    dialogEl.close = () => {
      dialogEl.removeAttribute('open');
    };

    fixture.componentInstance.handleAction({
      book: makeSummary({ authorCharacterName: null }),
      action: 'archive',
      note: 'Duplicado',
    });
    expect(fixture.componentInstance.pendingConfirm()?.action).toBe('archive');
    fixture.componentInstance.confirmPendingAction();
    const archiveReq = httpMock.expectOne(`/api/v1/books/moderation/${BOOK_ID_1}`);
    expect(archiveReq.request.body).toEqual({ action: 'archive', note: 'Duplicado' });
    archiveReq.flush(makeDetail({ moderationStatus: 'ARCHIVED' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(pageStore.feedback()).toContain('arquivado');
  });
});
