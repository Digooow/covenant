import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AudioEngineService } from '../../../core/audio/audio-engine.service';
import { AuthStore } from '../../../core/stores/auth.store';
import { CharacterStudioStore } from '../services/character-studio.store';
import { CharacterAvatarPreviewComponent } from './character-avatar-preview.component';
import { CreatorAttributesPanelComponent } from './creator-attributes-panel.component';
import { CreatorIdentityPanelComponent } from './creator-identity-panel.component';

@Component({
  selector: 'cov-character-creator-form',
  imports: [
    RouterLink,
    CharacterAvatarPreviewComponent,
    CreatorIdentityPanelComponent,
    CreatorAttributesPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './character-creator-form.component.html',
  styleUrl: './character-creator-form.component.scss',
})
export class CharacterCreatorFormComponent {
  readonly store = inject(CharacterStudioStore);
  readonly auth = inject(AuthStore);
  private readonly audioEngine = inject(AudioEngineService);
  readonly avatarStage = viewChild<CharacterAvatarPreviewComponent>('avatarStageRef');

  nudgeAvatar(delta: number): void {
    this.avatarStage()?.onNudge(delta);
    this.audioEngine.playUiTone('click');
  }

  toggleAvatarRotate(): void {
    this.avatarStage()?.onToggleAutoRotate();
    this.audioEngine.playUiTone('click');
  }

  resetAvatarCamera(): void {
    this.avatarStage()?.onResetCamera();
    this.audioEngine.playUiTone('click');
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    this.store.submitCreate();
  }
}
