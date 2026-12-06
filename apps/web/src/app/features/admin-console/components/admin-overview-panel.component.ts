import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AdminConsoleStore } from '../services/admin-console.store';

@Component({
  selector: 'cov-admin-overview-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-overview-panel.component.html',
  styleUrl: '../_admin-shared.scss',
})
export class AdminOverviewPanelComponent {
  readonly store = inject(AdminConsoleStore);

  readonly maxDailyCount = computed(() => {
    const state = this.store.overviewState();
    if (state.status !== 'success') {
      return 1;
    }
    return Math.max(1, ...state.data.dailySignups.map((item) => item.count));
  });

  barPercent(count: number): number {
    return Math.round((count / this.maxDailyCount()) * 100);
  }
}
