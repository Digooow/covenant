import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { WorldSessionStore } from '../../core/stores/world-session.store';

@Component({
  selector: 'cov-world-session-dock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-session-dock.component.html',
  styleUrl: './world-session-dock.component.scss',
})
export class WorldSessionDockComponent {
  private readonly session = inject(WorldSessionStore);

  onResume(): void {
    void this.session.resume();
  }

  onLeave(): void {
    void this.session.leave();
  }
}
