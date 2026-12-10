import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  CHARACTER_BODY_MODEL_META,
  CHARACTER_NAME_MAX_LENGTH,
  CHARACTER_NAME_MIN_LENGTH,
  CHARACTER_ORIGINS,
  type CharacterBodyModel,
  type CharacterOriginKey,
} from '@covenant/shared';
import { AudioEngineService } from '../../../core/audio/audio-engine.service';
import { GameAudioDirectorStore } from '../../../core/stores/game-audio-director.store';
import { CharacterStudioStore } from '../services/character-studio.store';
import { CreatorAppearancePickerComponent } from './creator-appearance-picker.component';
import { CreatorFacePickerComponent } from './creator-face-picker.component';
import { StudioPanelCornersComponent } from './studio-panel-corners.component';

@Component({
  selector: 'cov-creator-identity-panel',
  imports: [StudioPanelCornersComponent, CreatorAppearancePickerComponent, CreatorFacePickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './creator-identity-panel.component.html',
  styleUrl: './creator-identity-panel.component.scss',
})
export class CreatorIdentityPanelComponent {
  readonly store = inject(CharacterStudioStore);
  private readonly audioDirector = inject(GameAudioDirectorStore);
  private readonly audioEngine = inject(AudioEngineService);

  readonly minNameLength = CHARACTER_NAME_MIN_LENGTH;
  readonly maxNameLength = CHARACTER_NAME_MAX_LENGTH;
  readonly origins = CHARACTER_ORIGINS;
  readonly bodyModels = CHARACTER_BODY_MODEL_META;

  onNameInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setDraftName(input.value);
  }

  onBodyModelSelect(model: CharacterBodyModel): void {
    this.store.setDraftBodyModel(model);
    this.audioEngine.playUiTone('click');
  }

  onOriginSelect(originKey: CharacterOriginKey): void {
    this.store.setDraftOrigin(originKey);
    this.audioDirector.previewOrigin(originKey);
    this.audioEngine.playUiTone('confirm');
  }
}
