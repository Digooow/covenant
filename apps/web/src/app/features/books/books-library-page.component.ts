import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { BookCardComponent } from './components/book-card.component';
import type { BookShelfScope } from './services/book-api.client';
import { BooksStore } from './services/books.store';

const SHELF_TABS: readonly { readonly scope: BookShelfScope; readonly label: string }[] = [
  { scope: 'library', label: 'Biblioteca pública' },
  { scope: 'mine', label: 'Minha estante' },
];

@Component({
  selector: 'cov-books-library-page',
  imports: [CovMainHeadingDirective, RouterLink, BookCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './books-library-page.component.html',
  styleUrl: './books-library-page.component.scss',
})
export class BooksLibraryPageComponent {
  readonly store = inject(BooksStore);
  private readonly auth = inject(AuthStore);
  readonly tabs = SHELF_TABS;

  readonly page = computed(() => {
    const state = this.store.shelf();
    return state.status === 'success' ? state.data : null;
  });
  readonly hasPrevious = computed(() => (this.page()?.offset ?? 0) > 0);
  readonly hasNext = computed(() => {
    const page = this.page();
    return page ? page.offset + page.limit < page.total : false;
  });

  constructor() {
    effect(() => {
      if (this.auth.canAccessProtectedFeatures()) {
        untracked(() => this.store.loadShelf(this.store.scope()));
      }
    });
  }

  selectScope(scope: BookShelfScope): void {
    this.store.loadShelf(scope);
  }

  goToPage(direction: 1 | -1): void {
    const page = this.page();
    if (!page) {
      return;
    }
    this.store.loadShelf(this.store.scope(), Math.max(0, page.offset + direction * page.limit));
  }

  retry(): void {
    this.store.loadShelf(this.store.scope());
  }
}
