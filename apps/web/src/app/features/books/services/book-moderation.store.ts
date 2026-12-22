import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import {
  BOOK_LIST_DEFAULT_LIMIT,
  type BookListResponse,
  type BookModerationAction,
} from '@covenant/shared';
import { type Subscription, firstValueFrom } from 'rxjs';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { createAccountEpoch, resetOnAccountChange } from '../../../core/stores/account-scope.util';
import { BookApiClient } from './book-api.client';

export type ModerationQueueState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'success'; readonly data: BookListResponse };

const ACTION_SUCCESS_LABELS: Readonly<Record<BookModerationAction, string>> = {
  approve: 'Livro aprovado e publicado na biblioteca.',
  reject: 'Livro rejeitado pela moderação.',
  return_to_draft: 'Livro devolvido para rascunho do autor.',
  archive: 'Livro arquivado pela moderação.',
};

function formatModerationError(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 404) {
      return 'Este livro não foi encontrado na fila de moderação.';
    }
    if (err.status === 409) {
      return 'Este livro não está mais elegível para essa ação. Atualize a fila.';
    }
  }
  return extractApiErrorMessage(err, fallback);
}

@Injectable()
export class BookModerationStore implements OnDestroy {
  private readonly api = inject(BookApiClient);
  private readonly accountEpoch = createAccountEpoch();
  private queueSub: Subscription | null = null;

  private readonly queueSignal = signal<ModerationQueueState>({ status: 'idle' });
  private readonly offsetSignal = signal(0);
  private readonly pendingBookIdSignal = signal<string | null>(null);
  private readonly feedbackSignal = signal<string | null>(null);
  private readonly actionErrorSignal = signal<string | null>(null);

  readonly queue = this.queueSignal.asReadonly();
  readonly offset = this.offsetSignal.asReadonly();
  readonly pendingBookId = this.pendingBookIdSignal.asReadonly();
  readonly feedback = this.feedbackSignal.asReadonly();
  readonly actionError = this.actionErrorSignal.asReadonly();

  readonly page = computed(() => {
    const state = this.queueSignal();
    return state.status === 'success' ? state.data : null;
  });
  readonly hasPrevious = computed(() => this.offsetSignal() > 0);
  readonly hasNext = computed(() => {
    const current = this.page();
    return current ? current.offset + current.limit < current.total : false;
  });

  constructor() {
    resetOnAccountChange(() => this.reset());
  }

  ngOnDestroy(): void {
    this.accountEpoch.bump();
    this.queueSub?.unsubscribe();
    this.queueSub = null;
  }

  loadQueue(offset = this.offsetSignal()): void {
    const safeOffset = Math.max(0, offset);
    const epoch = this.accountEpoch.current();
    this.queueSub?.unsubscribe();
    this.offsetSignal.set(safeOffset);
    this.queueSignal.set({ status: 'loading' });
    this.queueSub = this.api.listModerationQueue(BOOK_LIST_DEFAULT_LIMIT, safeOffset).subscribe({
      next: (data) => {
        if (!this.accountEpoch.isCurrent(epoch)) {
          return;
        }
        if (data.items.length === 0 && safeOffset > 0 && data.total > 0) {
          const previousOffset = Math.max(0, safeOffset - BOOK_LIST_DEFAULT_LIMIT);
          this.loadQueue(previousOffset);
          return;
        }
        this.queueSignal.set({ status: 'success', data });
      },
      error: (err: unknown) => {
        if (!this.accountEpoch.isCurrent(epoch)) {
          return;
        }
        this.queueSignal.set({
          status: 'error',
          message: formatModerationError(err, 'Não foi possível carregar a fila de moderação.'),
        });
      },
    });
  }

  paginate(direction: -1 | 1): void {
    this.loadQueue(Math.max(0, this.offsetSignal() + direction * BOOK_LIST_DEFAULT_LIMIT));
  }

  async moderate(bookId: string, action: BookModerationAction, rawNote = ''): Promise<boolean> {
    if (this.pendingBookIdSignal() !== null) {
      return false;
    }
    const epoch = this.accountEpoch.current();
    const note = rawNote.trim();
    this.pendingBookIdSignal.set(bookId);
    this.feedbackSignal.set(null);
    this.actionErrorSignal.set(null);
    try {
      await firstValueFrom(this.api.moderateBook(bookId, note ? { action, note } : { action }));
      if (!this.accountEpoch.isCurrent(epoch)) {
        return false;
      }
      this.removeItemFromCurrentPage(bookId);
      this.feedbackSignal.set(ACTION_SUCCESS_LABELS[action]);
      return true;
    } catch (err) {
      if (this.accountEpoch.isCurrent(epoch)) {
        this.actionErrorSignal.set(
          formatModerationError(err, 'Não foi possível aplicar a decisão de moderação.'),
        );
      }
      return false;
    } finally {
      if (this.accountEpoch.isCurrent(epoch)) {
        this.pendingBookIdSignal.set(null);
      }
    }
  }

  private removeItemFromCurrentPage(bookId: string): void {
    const current = this.page();
    if (!current) {
      return;
    }
    const remaining = current.items.filter((item) => item.bookId !== bookId);
    const nextTotal = Math.max(0, current.total - 1);
    if (remaining.length === 0 && this.offsetSignal() > 0 && nextTotal > 0) {
      this.loadQueue(Math.max(0, this.offsetSignal() - BOOK_LIST_DEFAULT_LIMIT));
      return;
    }
    this.queueSignal.set({
      status: 'success',
      data: { ...current, items: remaining, total: nextTotal },
    });
  }

  private reset(): void {
    this.accountEpoch.bump();
    this.queueSub?.unsubscribe();
    this.queueSub = null;
    this.queueSignal.set({ status: 'idle' });
    this.offsetSignal.set(0);
    this.pendingBookIdSignal.set(null);
    this.feedbackSignal.set(null);
    this.actionErrorSignal.set(null);
  }
}
