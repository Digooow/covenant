import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  BOOK_CONTENT_MAX_LENGTH,
  BOOK_TITLE_MAX_LENGTH,
  CreateBookDraftSchema,
  countBookWords,
} from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { BookSignPanelComponent } from './components/book-sign-panel.component';
import { BooksStore } from './services/books.store';

@Component({
  selector: 'cov-book-editor-page',
  imports: [CovMainHeadingDirective, RouterLink, BookSignPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book-editor-page.component.html',
  styleUrl: './book-editor-page.component.scss',
})
export class BookEditorPageComponent {
  readonly bookId = input<string>();
  readonly store = inject(BooksStore);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  readonly titleMax = BOOK_TITLE_MAX_LENGTH;
  readonly contentMax = BOOK_CONTENT_MAX_LENGTH;

  readonly title = linkedSignal(() => this.store.activeBook()?.title ?? '');
  readonly content = linkedSignal(() => this.store.activeBook()?.content ?? '');
  readonly wordCount = computed(() => countBookWords(this.content()));
  readonly validationMessage = computed(() => {
    const result = CreateBookDraftSchema.safeParse({
      title: this.title(),
      content: this.content(),
    });
    return result.success ? null : (result.error.issues[0]?.message ?? 'Revise o livro.');
  });
  readonly isLoading = computed(() => this.store.book().status === 'loading');
  readonly savedDraft = computed(() => {
    const book = this.store.activeBook();
    return book?.status === 'DRAFT' ? book : null;
  });
  readonly hasUnsavedChanges = computed(() => {
    const book = this.store.activeBook();
    return book?.title !== this.title() || book.content !== this.content();
  });

  constructor() {
    effect(() => {
      if (!this.auth.canAccessProtectedFeatures()) {
        return;
      }
      const bookId = this.bookId();
      if (bookId) {
        this.store.openBook(bookId);
        return;
      }
      this.store.startNewBook();
    });
  }

  updateTitle(event: Event): void {
    this.title.set((event.target as HTMLInputElement).value);
  }

  updateContent(event: Event): void {
    this.content.set((event.target as HTMLTextAreaElement).value);
  }

  async save(): Promise<void> {
    if (this.validationMessage()) {
      return;
    }
    const isNew = !this.bookId();
    const saved = await this.store.saveDraft({ title: this.title(), content: this.content() });
    if (saved && isNew) {
      await this.router.navigate(['/biblioteca', saved.bookId, 'editar'], { replaceUrl: true });
    }
  }

  async sign(characterId: string): Promise<void> {
    const signed = await this.store.signDraft({ characterId });
    if (signed) {
      await this.router.navigate(['/biblioteca', signed.bookId]);
    }
  }

  async discard(): Promise<void> {
    if (await this.store.discardActiveDraft()) {
      await this.router.navigate(['/biblioteca']);
    }
  }
}
