import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { AdminOutboxStatusFilter } from '@covenant/shared';
import { AdminConsoleStore } from '../services/admin-console.store';

@Component({
  selector: 'cov-admin-database-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-database-panel.component.html',
  styleUrl: '../_admin-shared.scss',
})
export class AdminDatabasePanelComponent {
  readonly store = inject(AdminConsoleStore);

  onStatusChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as AdminOutboxStatusFilter;
    this.store.applyOutboxFilter(value);
  }
}
