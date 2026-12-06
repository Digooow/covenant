import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { AudioStore } from '../../core/stores/audio.store';
import {
  AudioSettingsControlsComponent,
  BACKGROUND_MODE_LABELS,
} from './audio-settings-controls.component';

@Component({
  selector: 'cov-audio-quick-menu',
  imports: [AudioSettingsControlsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audio-quick-menu.component.html',
  styleUrl: './audio-quick-menu.component.scss',
})
export class AudioQuickMenuComponent {
  private readonly audio = inject(AudioStore);
  private readonly hostRef = inject(ElementRef<HTMLElement>);

  readonly open = signal(false);
  readonly minimizeLabel = computed(() => BACKGROUND_MODE_LABELS[this.audio.backgroundMusicMode()]);

  toggle(): void {
    this.open.update((prev) => !prev);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.open()) {
      return;
    }
    const target = event.target;
    if (target instanceof Node && !this.hostRef.nativeElement.contains(target)) {
      this.open.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.open()) {
      this.open.set(false);
    }
  }
}
