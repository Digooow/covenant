import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import {
  type BackgroundAudioMode,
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

interface BackgroundModeOption {
  readonly mode: BackgroundAudioMode;
  readonly label: string;
}

const BACKGROUND_MODE_OPTIONS: readonly BackgroundModeOption[] = (
  [
    ['off', 'Desligar'],
    ['low', 'Baixar 25%'],
    ['keep', 'Manter'],
  ] as const
).map(([mode, label]) => ({ mode, label }));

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

  private readonly privacy = inject(PrivacyConsentStore);

  readonly perfOptions = PERF_OPTIONS;
  readonly musicGroups = MUSIC_TRACK_GROUPS;
  readonly adaptiveSelection = MUSIC_SELECTION_ADAPTIVE;
  readonly backgroundOptions = BACKGROUND_MODE_OPTIONS;
  readonly backgroundGroups = [
    {
      id: 'background-music',
      label: 'Música em segundo plano',
      current: this.audio.backgroundMusicMode,
      select: (mode: BackgroundAudioMode) => this.audio.setBackgroundMusicMode(mode),
    },
    {
      id: 'background-sfx',
      label: 'Efeitos em segundo plano',
      current: this.audio.backgroundSfxMode,
      select: (mode: BackgroundAudioMode) => this.audio.setBackgroundSfxMode(mode),
    },
  ] as const;

  openPrivacyDialog(): void {
    this.closed.emit();
    this.privacy.openDialog();
  }

  onToggleMusic(): void {
    this.audio.toggleMusic();
    this.audioDirector.unlockFromUserGesture();
  }

  onMusicSelectionChange(event: Event): void {
    const selectEl = event.target as HTMLSelectElement;
    this.audioDirector.selectMusic(parseMusicSelection(selectEl.value));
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
