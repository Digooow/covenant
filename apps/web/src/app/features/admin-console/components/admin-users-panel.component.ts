import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { AccountRole } from '@covenant/shared';
import { AdminConsoleStore } from '../services/admin-console.store';

@Component({
  selector: 'cov-admin-users-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-users-panel.component.html',
  styleUrl: '../_admin-shared.scss',
})
export class AdminUsersPanelComponent {
  readonly store = inject(AdminConsoleStore);

  readonly searchInput = signal(this.store.usersSearch());
  readonly roleInput = signal<AccountRole | 'ALL'>(this.store.usersRoleFilter());
  readonly verifiedInput = signal<'all' | 'true' | 'false'>(this.store.usersVerifiedFilter());

  onSearchInput(event: Event): void {
    this.searchInput.set((event.target as HTMLInputElement).value);
  }

  onRoleChange(event: Event): void {
    this.roleInput.set((event.target as HTMLSelectElement).value as AccountRole | 'ALL');
  }

  onVerifiedChange(event: Event): void {
    this.verifiedInput.set((event.target as HTMLSelectElement).value as 'all' | 'true' | 'false');
  }

  submitFilter(event: Event): void {
    event.preventDefault();
    this.store.applyUsersFilter({
      q: this.searchInput(),
      role: this.roleInput(),
      verified: this.verifiedInput(),
    });
  }
}
