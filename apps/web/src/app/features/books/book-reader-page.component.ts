import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { BOOK_STATUS_LABELS, splitBookParagraphs } from './services/book-display.util';
import { BooksStore } from './services/books.store';

@Component({
  selector: 'cov-book-reader-page',
  imports: [CovMainHeadingDirective, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book-reader-page.component.html',
  styleUrl: './book-reader-page.component.scss',
})
export class BookReaderPageComponent {
  readonly bookId = input.required<string>();
  readonly store = inject(BooksStore);
  private readonly auth = inject(AuthStore);

  readonly paragraphs = computed(() => splitBookParagraphs(this.store.activeBook()?.content ?? ''));
  readonly statusLabel = computed(() => {
    const book = this.store.activeBook();
    return book ? BOOK_STATUS_LABELS[book.status] : '';
  });
  readonly canEdit = computed(() => {
    const book = this.store.activeBook();
    return book?.isOwner === true && book.status === 'DRAFT';
  });
  readonly canPublish = computed(() => {
    const book = this.store.activeBook();
    return book?.isOwner === true && book.status === 'SIGNED';
  });

  constructor() {
    effect(() => {
      if (this.auth.canAccessProtectedFeatures()) {
        this.store.openBook(this.bookId());
      }
    });
  }

  publish(): void {
    void this.store.publishActiveBook();
  }

  retry(): void {
    this.store.openBook(this.bookId());
  }
}
