import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { WorldSessionStore } from '../../../core/stores/world-session.store';

const FULLSCREEN_LABELS = {
  enter: 'Tela cheia',
  exit: 'Sair da tela cheia',
} as const;

@Component({
  selector: 'cov-world-session-controls',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-session-controls.component.html',
  styleUrl: './world-session-controls.component.scss',
  host: {
    '(document:fullscreenchange)': 'syncFullscreen()',
  },
})
export class WorldSessionControlsComponent {
  private readonly page = inject(DOCUMENT);
  private readonly session = inject(WorldSessionStore);

  readonly fullscreenSupported = this.page.fullscreenEnabled === true;
  readonly fullscreenActive = signal(this.page.fullscreenElement !== null);
  readonly fullscreenLabel = computed(() =>
    this.fullscreenActive() ? FULLSCREEN_LABELS.exit : FULLSCREEN_LABELS.enter,
  );

  syncFullscreen(): void {
    this.fullscreenActive.set(this.page.fullscreenElement !== null);
  }

  async onToggleFullscreen(): Promise<void> {
    if (this.page.fullscreenElement) {
      await this.exitFullscreen();
      return;
    }
    await Promise.resolve(this.page.documentElement.requestFullscreen()).catch(() => undefined);
  }

  async onMinimize(): Promise<void> {
    await this.exitFullscreen();
    await this.session.minimize();
  }

  async onLeave(): Promise<void> {
    await this.exitFullscreen();
    await this.session.leave();
  }

  private async exitFullscreen(): Promise<void> {
    if (!this.page.fullscreenElement) return;
    await Promise.resolve(this.page.exitFullscreen()).catch(() => undefined);
  }
}
