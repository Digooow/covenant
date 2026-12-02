import { ChangeDetectionStrategy, Component, HostListener, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';

@Component({
  selector: 'cov-title-screen',
  imports: [RouterLink, CovMainHeadingDirective, CovenantCrestMarkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './title-screen.component.html',
  styleUrl: './title-screen.component.scss',
})
export class TitleScreenComponent {
  readonly audio = inject(AudioStore);
  readonly audioDirector = inject(GameAudioDirectorStore);
  private readonly router = inject(Router);

  readonly audioActionLabel = computed(() => {
    if (this.audio.muted() || !this.audio.musicEnabled()) {
      return 'Música: Desativada';
    }
    if (this.audioDirector.isAwaitingGesture()) {
      return 'Ativar Trilha Sonora';
    }
    return `♪ ${this.audioDirector.activeTrack().title}`;
  });

  toggleTitleAudio(): void {
    if (this.audio.muted()) {
      this.audio.setMuted(false);
    }
    if (!this.audio.musicEnabled()) {
      this.audio.setMusicEnabled(true);
      this.audioDirector.unlockFromUserGesture();
      return;
    }
    if (this.audioDirector.isAwaitingGesture()) {
      this.audioDirector.unlockFromUserGesture();
      return;
    }
    this.audio.toggleMusic();
  }

  @HostListener('window:keydown', ['$event'])
  onStartShortcut(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.matches('input, textarea, select, button, a, [contenteditable]') ||
        target.closest('dialog[open]') !== null)
    ) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      void this.router.navigateByUrl('/inicio');
    }
  }
}
