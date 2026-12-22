import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  BOOK_MODERATION_NOTE_MAX_LENGTH,
  type BookModerationAction,
  type BookSummary,
} from '@covenant/shared';
import { formatBookStatusLabel } from '../services/book-display.util';

export interface BookModerationRequest {
  readonly book: BookSummary;
  readonly action: BookModerationAction;
  readonly note: string;
}

@Component({
  selector: 'cov-book-moderation-item',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book-moderation-item.component.html',
  styleUrl: './book-moderation-item.component.scss',
})
export class BookModerationItemComponent {
  readonly book = input.required<BookSummary>();
  readonly busy = input(false);
  readonly anyPending = input(false);
  readonly actionRequested = output<BookModerationRequest>();

  readonly noteMax = BOOK_MODERATION_NOTE_MAX_LENGTH;
  readonly note = signal('');
  readonly statusLabel = computed(() =>
    formatBookStatusLabel(this.book().status, this.book().moderationStatus),
  );
  readonly authorLabel = computed(() => this.book().authorCharacterName ?? 'Autor removido');
  readonly controlsDisabled = computed(() => this.busy() || this.anyPending());

  updateNote(event: Event): void {
    this.note.set((event.target as HTMLTextAreaElement).value);
  }

  emitAction(action: BookModerationAction): void {
    if (this.controlsDisabled()) {
      return;
    }
    this.actionRequested.emit({ book: this.book(), action, note: this.note() });
  }
}
