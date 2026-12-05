import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { BookSummary } from '@covenant/shared';
import { BOOK_STATUS_LABELS } from '../services/book-display.util';

@Component({
  selector: 'cov-book-card',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book-card.component.html',
  styleUrl: './book-card.component.scss',
})
export class BookCardComponent {
  readonly book = input.required<BookSummary>();
  readonly statusLabel = computed(() => BOOK_STATUS_LABELS[this.book().status]);
}
