import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { DevkitAgentCatalogResponse, DevkitAgentThreadSummary } from '@covenant/shared';

@Component({
  selector: 'cov-devkit-thread-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './devkit-thread-sidebar.component.html',
  styleUrl: './devkit-thread-sidebar.component.scss',
})
export class DevkitThreadSidebarComponent {
  readonly catalog = input.required<DevkitAgentCatalogResponse>();
  readonly threads = input.required<readonly DevkitAgentThreadSummary[]>();
  readonly activeThreadId = input<string | null>(null);
  readonly mutating = input(false);

  readonly newThreadRequested = output<void>();
  readonly threadSelected = output<string>();
  readonly threadDeleted = output<string>();
}
