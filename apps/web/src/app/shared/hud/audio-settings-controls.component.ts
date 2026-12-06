import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { BackgroundAudioMode } from '@covenant/shared';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';

export interface BackgroundModeOption {
  readonly mode: BackgroundAudioMode;
  readonly label: string;
  readonly description: string;
}

export const BACKGROUND_MODE_OPTIONS: readonly BackgroundModeOption[] = (
  [
    ['off', 'Parar', 'Para quando o jogo está minimizado ou em segundo plano'],
    [
      'low',
      'Diminuir',
      'Diminui o volume para 25% quando o jogo está minimizado ou em segundo plano',
    ],
    [
      'keep',
      'Continuar',
      'Continua no mesmo volume quando o jogo está minimizado ou em segundo plano',
    ],
  ] as const
).map(([mode, label, description]) => ({ mode, label, description }));

export const BACKGROUND_MODE_LABELS: Readonly<Record<BackgroundAudioMode, string>> = {
  off: 'Parar',
  low: 'Diminuir',
  keep: 'Continuar',
};

const BACKGROUND_MUSIC_HINTS: Readonly<Record<BackgroundAudioMode, string>> = {
  off: 'Ao minimizar ou trocar de janela: música para.',
  low: 'Ao minimizar ou trocar de janela: música diminui para 25%.',
  keep: 'Ao minimizar ou trocar de janela: música continua no mesmo volume.',
};

@Component({
  selector: 'cov-audio-settings-controls',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audio-settings-controls.component.html',
  styleUrl: './audio-settings-controls.component.scss',
})
export class AudioSettingsControlsComponent {
  readonly Math = Math;
  readonly audio = inject(AudioStore);
  readonly audioDirector = inject(GameAudioDirectorStore);

  readonly headingId = input('cov-settings-audio-heading');
  readonly volumeInputId = input('cov-music-volume');
  readonly showTrackNote = input(true);

  readonly backgroundOptions = BACKGROUND_MODE_OPTIONS;
  readonly backgroundGroups = [
    {
      id: 'background-music',
      label: 'Música quando minimizado',
      current: this.audio.backgroundMusicMode,
      select: (mode: BackgroundAudioMode) => this.selectBackgroundMusicMode(mode),
    },
    {
      id: 'background-sfx',
      label: 'Efeitos quando minimizado',
      current: this.audio.backgroundSfxMode,
      select: (mode: BackgroundAudioMode) => this.audio.setBackgroundSfxMode(mode),
    },
  ] as const;

  readonly backgroundMusicHint = computed(
    () => BACKGROUND_MUSIC_HINTS[this.audio.backgroundMusicMode()],
  );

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

  private selectBackgroundMusicMode(mode: BackgroundAudioMode): void {
    this.audio.setBackgroundMusicMode(mode);
    if (mode !== 'off' && this.audio.musicEnabled() && !this.audio.muted()) {
      this.audioDirector.unlockFromUserGesture();
    }
  }
}
