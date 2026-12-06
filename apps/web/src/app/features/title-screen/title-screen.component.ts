import { ChangeDetectionStrategy, Component, HostListener, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { AudioQuickMenuComponent } from '../../shared/hud/audio-quick-menu.component';

@Component({
  selector: 'cov-title-screen',
  imports: [RouterLink, CovMainHeadingDirective, AudioQuickMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './title-screen.component.html',
  styleUrl: './title-screen.component.scss',
})
export class TitleScreenComponent {
  readonly audio = inject(AudioStore);
  readonly audioDirector = inject(GameAudioDirectorStore);
  private readonly router = inject(Router);

  readonly isMusicOn = computed(
    () =>
      !this.audio.muted() && this.audio.musicEnabled() && !this.audioDirector.isAwaitingGesture(),
  );

  toggleTitleAudio(): void {
    if (this.isMusicOn()) {
      this.audio.setMusicEnabled(false);
      return;
    }
    this.audio.setMuted(false);
    this.audio.setMusicEnabled(true);
    this.audioDirector.unlockFromUserGesture();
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
