import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import type { PerfPreference } from '@covenant/shared';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { QualityStore } from '../../core/stores/quality.store';
import { ScenarioStore } from '../../core/stores/scenario.store';

interface PerfOption {
  readonly id: PerfPreference;
  readonly label: string;
}

const PERF_OPTIONS: readonly PerfOption[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'ultra', label: 'Ultra' },
  { id: 'balanced', label: 'Equil.' },
  { id: 'lite', label: 'Lite' },
];

@Component({
  selector: 'cov-hud-settings-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-settings-menu.component.html',
  styleUrl: './hud-settings-menu.component.scss',
})
export class HudSettingsMenuComponent {
  readonly Math = Math;
  readonly scenarioStore = inject(ScenarioStore);
  readonly quality = inject(QualityStore);
  readonly audio = inject(AudioStore);
  readonly audioDirector = inject(GameAudioDirectorStore);

  readonly open = input<boolean>(false);
  readonly toggled = output<void>();
  readonly closed = output<void>();

  readonly perfOptions = PERF_OPTIONS;

  onToggleMusic(): void {
    this.audio.toggleMusic();
    this.audioDirector.unlockFromUserGesture();
  }

  onMusicVolumeInput(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const percent = Number(inputEl.value);
    if (Number.isFinite(percent)) {
      this.audio.setMusicVolume(percent / 100);
      this.audioDirector.unlockFromUserGesture();
    }
  }
}
