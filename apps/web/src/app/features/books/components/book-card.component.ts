import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { BookSummary } from '@covenant/shared';
import { formatBookStatusLabel } from '../services/book-display.util';

@Component({
  selector: 'cov-book-card',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book-card.component.html',
  styleUrl: './book-card.component.scss',
})
export class BookCardComponent {
  readonly book = input.required<BookSummary>();
  readonly statusLabel = computed(() =>
    formatBookStatusLabel(this.book().status, this.book().moderationStatus),
  );
}
