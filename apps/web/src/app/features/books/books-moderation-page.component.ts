import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/stores/auth.store';
import { DialogLightDismissDirective } from '../../shared/directives/dialog-light-dismiss.directive';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import {
  BookModerationItemComponent,
  type BookModerationRequest,
} from './components/book-moderation-item.component';
import { BookModerationStore } from './services/book-moderation.store';

const CONFIRMABLE_ACTIONS = new Set(['archive', 'return_to_draft']);

@Component({
  selector: 'cov-books-moderation-page',
  imports: [
    CovMainHeadingDirective,
    DialogLightDismissDirective,
    RouterLink,
    BookModerationItemComponent,
  ],
  providers: [BookModerationStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './books-moderation-page.component.html',
  styleUrl: './books-moderation-page.component.scss',
})
export class BooksModerationPageComponent {
  readonly store = inject(BookModerationStore);
  private readonly auth = inject(AuthStore);
  private readonly confirmDialog = viewChild<ElementRef<HTMLDialogElement>>('confirmDialog');

  readonly pendingConfirm = signal<BookModerationRequest | null>(null);
  readonly confirmTitle = computed(() =>
    this.pendingConfirm()?.action === 'archive'
      ? 'Confirmar arquivamento'
      : 'Confirmar retorno para rascunho',
  );
  readonly confirmDescription = computed(() => {
    const req = this.pendingConfirm();
    if (!req) {
      return '';
    }
    if (req.action === 'archive') {
      return `Arquivar "${req.book.title}" retira a obra da biblioteca pública.`;
    }
    return `Devolver "${req.book.title}" para rascunho permite que o autor volte a editá-lo.`;
  });

  constructor() {
    effect(() => {
      if (this.auth.canModerateBooks()) {
        untracked(() => this.store.loadQueue(0));
      }
    });
  }

  handleAction(request: BookModerationRequest): void {
    if (CONFIRMABLE_ACTIONS.has(request.action)) {
      this.pendingConfirm.set(request);
      this.confirmDialog()?.nativeElement.showModal();
      return;
    }
    void this.store.moderate(request.book.bookId, request.action, request.note);
  }

  confirmPendingAction(): void {
    const req = this.pendingConfirm();
    this.confirmDialog()?.nativeElement.close();
    this.pendingConfirm.set(null);
    if (!req) {
      return;
    }
    void this.store.moderate(req.book.bookId, req.action, req.note);
  }

  cancelConfirm(): void {
    this.confirmDialog()?.nativeElement.close();
    this.pendingConfirm.set(null);
  }

  onDialogClosed(): void {
    this.pendingConfirm.set(null);
  }
}
