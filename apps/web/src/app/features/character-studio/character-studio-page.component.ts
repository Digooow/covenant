import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { AuthStore } from '../../core/stores/auth.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { CharacterBazaarPanelComponent } from './components/character-bazaar-panel.component';
import { CharacterCreatorFormComponent } from './components/character-creator-form.component';
import { CharacterSheetViewComponent } from './components/character-sheet-view.component';
import { CharacterStudioStore } from './services/character-studio.store';

@Component({
  selector: 'cov-character-studio-page',
  imports: [
    CovMainHeadingDirective,
    CovenantCrestMarkComponent,
    CharacterCreatorFormComponent,
    CharacterSheetViewComponent,
    CharacterBazaarPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './character-studio-page.component.html',
  styleUrl: './character-studio-page.component.scss',
})
export class CharacterStudioPageComponent {
  readonly store = inject(CharacterStudioStore);
  readonly auth = inject(AuthStore);

  readonly pageTitle = computed(() => {
    const tab = this.store.activeTab();
    if (tab === 'sheet') return 'Ficha & Prática';
    if (tab === 'bazaar') return 'Bazar de Chars';
    return 'Criação de Personagem';
  });

  constructor() {
    effect(() => {
      this.auth.isAuthenticated();
      this.store.loadCharacters();
    });
  }
}
