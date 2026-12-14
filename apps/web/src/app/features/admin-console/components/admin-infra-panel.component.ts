import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { AdminRedisPurgeablePrefix, AdminRedisQuery } from '@covenant/shared';
import { AdminConsoleStore } from '../services/admin-console.store';

@Component({
  selector: 'cov-admin-infra-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-infra-panel.component.html',
  styleUrl: '../_admin-shared.scss',
})
export class AdminInfraPanelComponent {
  readonly store = inject(AdminConsoleStore);
  readonly mode = input.required<'redis' | 'kafka' | 'telemetry'>();

  onRedisPrefixChange(event: Event): void {
    const prefix = (event.target as HTMLSelectElement).value as AdminRedisQuery['prefix'];
    this.store.selectRedisPrefix(prefix);
  }

  onPurgePrefixChange(event: Event): void {
    const prefix = (event.target as HTMLSelectElement).value as AdminRedisPurgeablePrefix;
    this.store.selectPurgePrefix(prefix);
  }

  readinessEntries(deps: Record<string, { status: string; latencyMs: number }>) {
    return Object.entries(deps).map(([name, info]) => ({ name, ...info }));
  }
}
