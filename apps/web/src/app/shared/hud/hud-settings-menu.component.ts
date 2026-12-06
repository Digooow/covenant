import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import {
  MUSIC_SELECTION_ADAPTIVE,
  MUSIC_TRACK_GROUPS,
  type PerfPreference,
  parseMusicSelection,
} from '@covenant/shared';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { PrivacyConsentStore } from '../../core/stores/privacy-consent.store';
import { QualityStore } from '../../core/stores/quality.store';
import { ScenarioStore } from '../../core/stores/scenario.store';
import { AudioSettingsControlsComponent } from './audio-settings-controls.component';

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
  imports: [AudioSettingsControlsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-settings-menu.component.html',
  styleUrl: './hud-settings-menu.component.scss',
})
export class HudSettingsMenuComponent {
  readonly scenarioStore = inject(ScenarioStore);
  readonly quality = inject(QualityStore);
  readonly audio = inject(AudioStore);
  readonly audioDirector = inject(GameAudioDirectorStore);

  readonly open = input<boolean>(false);
  readonly toggled = output<void>();
  readonly closed = output<void>();

  private readonly privacy = inject(PrivacyConsentStore);

  readonly perfOptions = PERF_OPTIONS;
  readonly musicGroups = MUSIC_TRACK_GROUPS;
  readonly adaptiveSelection = MUSIC_SELECTION_ADAPTIVE;

  openPrivacyDialog(): void {
    this.closed.emit();
    this.privacy.openDialog();
  }

  onMusicSelectionChange(event: Event): void {
    const selectEl = event.target as HTMLSelectElement;
    this.audioDirector.selectMusic(parseMusicSelection(selectEl.value));
  }
}
