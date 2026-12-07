import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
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

  onSubmit(event: Event): void {
    event.preventDefault();
    this.store.submitCreate();
  }
}
