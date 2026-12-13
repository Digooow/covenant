import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import {
  MUSIC_PLAYER_SOURCE_LABELS,
  MUSIC_SELECTION_ADAPTIVE,
  MUSIC_TRACK_OPTGROUPS,
  type PerfPreference,
  parseMusicSelection,
} from '@covenant/shared';
import { ApiCreditsStore } from '../../core/stores/api-credits.store';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { PrivacyConsentStore } from '../../core/stores/privacy-consent.store';
import { QualityStore } from '../../core/stores/quality.store';
import { ScenarioStore } from '../../core/stores/scenario.store';
import { WorldPerfStore } from '../../core/stores/world-perf.store';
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
  readonly worldPerf = inject(WorldPerfStore);
  readonly audio = inject(AudioStore);
  readonly audioDirector = inject(GameAudioDirectorStore);

  readonly open = input<boolean>(false);
  readonly toggled = output<void>();
  readonly closed = output<void>();

  private readonly apiCredits = inject(ApiCreditsStore);
  private readonly privacy = inject(PrivacyConsentStore);

  readonly perfOptions = PERF_OPTIONS;
  readonly musicGroups = MUSIC_TRACK_OPTGROUPS;
  readonly playerSourceLabels = MUSIC_PLAYER_SOURCE_LABELS;
  readonly displayedScenarioId = computed(() => this.scenarioStore.resolveEffectiveScenarioId());
  readonly isScreenSyncLocked = computed(
    () =>
      this.scenarioStore.activeScenario() === 'contextual' &&
      !this.scenarioStore.autoEnabled() &&
      this.audioDirector.musicSelection() === MUSIC_SELECTION_ADAPTIVE,
  );

  toggleScreenSyncLock(): void {
    if (this.isScreenSyncLocked()) {
      this.scenarioStore.selectScenario(this.scenarioStore.resolveEffectiveScenarioId());
      this.audioDirector.selectMusic(this.audioDirector.activeTrack().id);
      return;
    }
    this.scenarioStore.selectScenario('contextual');
    this.audioDirector.selectMusic(MUSIC_SELECTION_ADAPTIVE);
    this.audio.setMusicEndBehavior('repeat');
  }

  openPrivacyDialog(): void {
    this.closed.emit();
    this.privacy.openDialog();
  }

  openCreditsDialog(): void {
    this.closed.emit();
    this.apiCredits.openDialog();
  }

  openMusicPlayer(): void {
    this.closed.emit();
    this.audioDirector.openPlayerDialog();
  }

  toggleWorldPerfHud(): void {
    this.worldPerf.toggle();
    if (this.worldPerf.visible()) {
      this.closed.emit();
    }
  }

  onMusicSelectionChange(event: Event): void {
    const selectEl = event.target as HTMLSelectElement;
    this.audioDirector.selectMusic(parseMusicSelection(selectEl.value));
  }
}
