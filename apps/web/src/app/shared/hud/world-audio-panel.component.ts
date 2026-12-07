import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  AMBIENT_MUSIC_ACTIVITIES,
  AMBIENT_MUSIC_ACTIVITY_LABELS,
  type AmbientMusicActivity,
  CITY_MUSIC_CATALOG,
  type CityId,
  REGION_MUSIC_CATALOG,
  type RegionId,
  type WorldTimeOfDay,
} from '@covenant/shared';
import { AudioEngineService } from '../../core/audio/audio-engine.service';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';

interface TimeOption {
  readonly id: WorldTimeOfDay;
  readonly label: string;
}

const TIME_OPTIONS: readonly TimeOption[] = [
  { id: 'dawn', label: 'Amanhecer' },
  { id: 'day', label: 'Dia' },
  { id: 'dusk', label: 'Crepúsculo' },
  { id: 'night', label: 'Noite' },
];

@Component({
  selector: 'cov-world-audio-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-audio-panel.component.html',
  styleUrl: './world-audio-panel.component.scss',
})
export class WorldAudioPanelComponent {
  readonly audio = inject(AudioStore);
  readonly director = inject(GameAudioDirectorStore);
  private readonly audioEngine = inject(AudioEngineService);

  readonly regions = REGION_MUSIC_CATALOG;
  readonly cities = CITY_MUSIC_CATALOG;
  readonly timeOptions = TIME_OPTIONS;
  readonly activityOptions = AMBIENT_MUSIC_ACTIVITIES;
  readonly activityLabels = AMBIENT_MUSIC_ACTIVITY_LABELS;

  readonly playbackBadge = computed(() => {
    switch (this.director.playbackStatus()) {
      case 'playing':
        return 'Tocando';
      case 'awaiting-gesture':
        return 'Clique para tocar';
      case 'muted':
        return 'Mudo';
      default:
        return 'Pausado';
    }
  });

  selectRegion(regionId: RegionId): void {
    this.ensureWorldMode();
    this.director.enterRegion(regionId);
    this.audioEngine.playUiTone('portal');
  }

  selectCity(cityId: CityId | null): void {
    this.ensureWorldMode();
    if (cityId === null) {
      this.director.exitCity();
    } else {
      this.director.enterCity(cityId);
    }
    this.audioEngine.playUiTone('confirm');
  }

  selectTimeOfDay(phase: WorldTimeOfDay): void {
    this.director.unlockFromUserGesture();
    this.director.setTimeOfDay(phase);
    this.audioEngine.playUiTone('click');
  }

  selectActivity(activity: AmbientMusicActivity): void {
    this.ensureWorldMode();
    this.director.setAmbientActivity(activity);
    this.audioEngine.playUiTone('click');
  }

  triggerCombatState(kind: 'peace' | 'pvp' | 'attacked' | 'war'): void {
    this.director.unlockFromUserGesture();
    if (kind === 'peace') {
      this.ensureWorldMode();
      this.director.clearCombat();
      this.director.setWarActive(false);
      this.audioEngine.playUiTone('confirm');
      return;
    }
    if (kind === 'pvp') {
      this.director.setWarActive(false);
      this.director.enterPvp();
      this.audioEngine.playUiTone('alert');
      return;
    }
    if (kind === 'attacked') {
      this.director.setWarActive(false);
      this.director.notifyAttackedByPlayer('Saqueador');
      return;
    }
    this.director.setWarActive(true, 'Cidadela do Pacto');
  }

  private ensureWorldMode(): void {
    this.director.unlockFromUserGesture();
    if (this.director.state().screen !== 'world') {
      this.director.dispatch({ type: 'screen.changed', screen: 'world' });
    }
  }
}
