import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReportBookSchema, canEditBook, canPublishBook } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { formatBookStatusLabel, splitBookParagraphs } from './services/book-display.util';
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

  readonly reportReason = signal('');
  readonly reportFeedback = signal<string | null>(null);
  readonly paragraphs = computed(() => splitBookParagraphs(this.store.activeBook()?.content ?? ''));
  readonly statusLabel = computed(() => {
    const book = this.store.activeBook();
    return book ? formatBookStatusLabel(book.status, book.moderationStatus) : '';
  });
  readonly canEdit = computed(() => {
    const book = this.store.activeBook();
    return book?.isOwner === true && canEditBook(book.status);
  });
  readonly canPublish = computed(() => {
    const book = this.store.activeBook();
    return book?.isOwner === true && canPublishBook(book.status);
  });
  readonly canReport = computed(() => {
    const book = this.store.activeBook();
    return book?.status === 'PUBLISHED' && book.moderationStatus === 'APPROVED' && !book.isOwner;
  });
  readonly reportValid = computed(
    () => ReportBookSchema.safeParse({ reason: this.reportReason() }).success,
  );

  constructor() {
    effect(() => {
      if (this.auth.canAccessProtectedFeatures()) {
        this.reportReason.set('');
        this.reportFeedback.set(null);
        this.store.openBook(this.bookId());
      }
    });
  }

  publish(): void {
    void this.store.publishActiveBook();
  }

  updateReportReason(event: Event): void {
    this.reportReason.set((event.target as HTMLTextAreaElement).value);
  }

  async submitReport(): Promise<void> {
    if (!this.reportValid()) {
      return;
    }
    const message = await this.store.reportActiveBook(this.reportReason().trim());
    if (message) {
      this.reportReason.set('');
      this.reportFeedback.set(message);
    }
  }

  retry(): void {
    this.store.openBook(this.bookId());
  }
}
