import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import {
  type AsyncState,
  BOOK_LIST_DEFAULT_LIMIT,
  type BookDetail,
  type BookListResponse,
  type SignBookInput,
} from '@covenant/shared';
import { type Observable, type Subscription, firstValueFrom } from 'rxjs';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { resetOnAccountChange } from '../../../core/stores/account-scope.util';
import { BookApiClient, type BookShelfScope } from './book-api.client';

export interface BookDraftForm {
  readonly title: string;
  readonly content: string;
}

export type BookMutationState =
  | { readonly status: 'idle' }
  | { readonly status: 'submitting' }
  | { readonly status: 'error'; readonly message: string };

function toErrorState<T>(err: unknown, fallback: string): AsyncState<T> {
  return {
    status: 'error',
    error: {
      code: 'BOOKS_REQUEST_FAILED',
      message: extractApiErrorMessage(err, fallback),
      retryable: true,
    },
  };
}

@Injectable({ providedIn: 'root' })
export class BooksStore implements OnDestroy {
  private readonly api = inject(BookApiClient);
  private shelfSub: Subscription | null = null;
  private bookSub: Subscription | null = null;

  private readonly scopeSignal = signal<BookShelfScope>('library');
  private readonly shelfSignal = signal<AsyncState<BookListResponse>>({ status: 'idle' });
  private readonly bookSignal = signal<AsyncState<BookDetail>>({ status: 'idle' });
  private readonly mutationSignal = signal<BookMutationState>({ status: 'idle' });

  readonly scope = this.scopeSignal.asReadonly();
  readonly shelf = this.shelfSignal.asReadonly();
  readonly book = this.bookSignal.asReadonly();
  readonly mutation = this.mutationSignal.asReadonly();
  readonly isSubmitting = computed(() => this.mutationSignal().status === 'submitting');
  readonly mutationError = computed(() => {
    const state = this.mutationSignal();
    return state.status === 'error' ? state.message : null;
  });
  readonly activeBook = computed(() => {
    const state = this.bookSignal();
    return state.status === 'success' ? state.data : null;
  });

  loadShelf(scope: BookShelfScope, offset = 0): void {
    this.shelfSub?.unsubscribe();
    this.scopeSignal.set(scope);
    this.shelfSignal.set({ status: 'loading' });
    this.shelfSub = this.api.listBooks(scope, BOOK_LIST_DEFAULT_LIMIT, offset).subscribe({
      next: (page) => this.shelfSignal.set(this.toShelfState(scope, page)),
      error: (err: unknown) =>
        this.shelfSignal.set(toErrorState(err, 'Não foi possível carregar a estante.')),
    });
  }

  openBook(bookId: string): void {
    this.bookSub?.unsubscribe();
    this.bookSignal.set({ status: 'loading' });
    this.mutationSignal.set({ status: 'idle' });
    this.bookSub = this.api.getBook(bookId).subscribe({
      next: (book) => this.bookSignal.set({ status: 'success', data: book }),
      error: (err: unknown) => this.bookSignal.set(toErrorState(err, 'Livro indisponível.')),
    });
  }

  constructor() {
    resetOnAccountChange(() => this.resetAccountState());
  }

  ngOnDestroy(): void {
    this.shelfSub?.unsubscribe();
    this.bookSub?.unsubscribe();
  }

  /** Cancela cargas em voo e descarta estante e rascunhos da conta que saiu. */
  private resetAccountState(): void {
    this.ngOnDestroy();
    this.scopeSignal.set('library');
    this.shelfSignal.set({ status: 'idle' });
    this.bookSignal.set({ status: 'idle' });
    this.mutationSignal.set({ status: 'idle' });
  }

  startNewBook(): void {
    this.bookSignal.set({ status: 'idle' });
    this.mutationSignal.set({ status: 'idle' });
  }

  saveDraft(form: BookDraftForm): Promise<BookDetail | null> {
    const current = this.activeBook();
    const request$ = current
      ? this.api.updateDraft(current.bookId, { ...form, expectedRevision: current.revision })
      : this.api.createDraft(form);
    return this.runMutation(request$, 'Não foi possível salvar o rascunho.');
  }

  signDraft(input: SignBookInput): Promise<BookDetail | null> {
    const current = this.activeBook();
    if (!current) {
      return Promise.resolve(null);
    }
    return this.runMutation(
      this.api.signDraft(current.bookId, input),
      'Não foi possível assinar o livro.',
    );
  }

  publishActiveBook(): Promise<BookDetail | null> {
    const current = this.activeBook();
    if (!current) {
      return Promise.resolve(null);
    }
    return this.runMutation(
      this.api.publishBook(current.bookId),
      'Não foi possível publicar o livro.',
    );
  }

  async discardActiveDraft(): Promise<boolean> {
    if (this.isSubmitting()) {
      return false;
    }
    const current = this.activeBook();
    if (!current) {
      return false;
    }
    this.mutationSignal.set({ status: 'submitting' });
    try {
      await firstValueFrom(this.api.discardDraft(current.bookId));
      this.mutationSignal.set({ status: 'idle' });
      this.bookSignal.set({ status: 'idle' });
      return true;
    } catch (err) {
      this.failMutation(err, 'Não foi possível descartar o rascunho.');
      return false;
    }
  }

  async reportActiveBook(reason: string): Promise<string | null> {
    const current = this.activeBook();
    if (!current || this.isSubmitting()) {
      return null;
    }
    this.mutationSignal.set({ status: 'submitting' });
    try {
      const response = await firstValueFrom(this.api.reportBook(current.bookId, { reason }));
      this.mutationSignal.set({ status: 'idle' });
      return response.message;
    } catch (err) {
      this.failMutation(err, 'Não foi possível enviar a denúncia.');
      return null;
    }
  }

  private async runMutation(
    request$: Observable<BookDetail>,
    fallback: string,
  ): Promise<BookDetail | null> {
    if (this.isSubmitting()) {
      return null;
    }
    this.mutationSignal.set({ status: 'submitting' });
    try {
      const book = await firstValueFrom(request$);
      this.bookSignal.set({ status: 'success', data: book });
      this.mutationSignal.set({ status: 'idle' });
      return book;
    } catch (err) {
      this.failMutation(err, fallback);
      return null;
    }
  }

  private failMutation(err: unknown, fallback: string): void {
    this.mutationSignal.set({ status: 'error', message: extractApiErrorMessage(err, fallback) });
  }

  private toShelfState(
    scope: BookShelfScope,
    page: BookListResponse,
  ): AsyncState<BookListResponse> {
    if (page.total > 0) {
      return { status: 'success', data: page };
    }
    const reason =
      scope === 'mine'
        ? 'Sua estante está vazia. Que tal escrever a primeira crônica?'
        : 'Nenhum livro publicado ainda. Seja o primeiro cronista do Covenant.';
    return { status: 'empty', reason };
  }
}
