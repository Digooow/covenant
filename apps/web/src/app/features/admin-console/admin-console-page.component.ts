import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { AdminDatabasePanelComponent } from './components/admin-database-panel.component';
import { AdminInfraPanelComponent } from './components/admin-infra-panel.component';
import { AdminOverviewPanelComponent } from './components/admin-overview-panel.component';
import { AdminUsersPanelComponent } from './components/admin-users-panel.component';
import { AdminConsoleStore, type AdminConsoleTab } from './services/admin-console.store';

type AdminTabTuple = readonly [id: AdminConsoleTab, label: string];

const ADMIN_TABS: ReadonlyArray<{ readonly id: AdminConsoleTab; readonly label: string }> = (
  [
    ['overview', 'Visão Geral'],
    ['users', 'Usuários'],
    ['database', 'Banco & Outbox'],
    ['redis', 'Redis & Cache'],
    ['kafka', 'Kafka & DLQ'],
    ['telemetry', 'Telemetria'],
  ] as const satisfies readonly AdminTabTuple[]
).map(([id, label]) => ({ id, label }));

@Component({
  selector: 'cov-admin-console-page',
  imports: [
    CovMainHeadingDirective,
    AdminOverviewPanelComponent,
    AdminUsersPanelComponent,
    AdminDatabasePanelComponent,
    AdminInfraPanelComponent,
  ],
  providers: [AdminConsoleStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-console-page.component.html',
  styleUrl: './admin-console-page.component.scss',
})
export class AdminConsolePageComponent implements OnInit {
  readonly store = inject(AdminConsoleStore);
  readonly tabs = ADMIN_TABS;

  ngOnInit(): void {
    this.store.loadTab('overview');
  }
}
