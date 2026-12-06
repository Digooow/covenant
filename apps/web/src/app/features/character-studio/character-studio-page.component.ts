import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { AuthStore } from '../../core/stores/auth.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { AudioQuickMenuComponent } from '../../shared/hud/audio-quick-menu.component';
import { CharacterBazaarPanelComponent } from './components/character-bazaar-panel.component';
import { CharacterCreatorFormComponent } from './components/character-creator-form.component';
import { CharacterSheetViewComponent } from './components/character-sheet-view.component';
import { CharacterStudioStore } from './services/character-studio.store';

export const CREATE_CHARACTER_QUERY_PARAM = 'criar';
const WORLD_ROUTE = '/mundo/explorar';

@Component({
  selector: 'cov-character-studio-page',
  imports: [
    RouterLink,
    CovMainHeadingDirective,
    CovenantCrestMarkComponent,
    AudioQuickMenuComponent,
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
  private readonly roster = inject(ActiveCharacterStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly pageTitle = computed(() => {
    const tab = this.store.activeTab();
    if (tab === 'sheet') return 'Ficha & Prática';
    if (tab === 'bazaar') return 'Bazar de Chars';
    return 'Criação de Personagem';
  });

  constructor() {
    const preferCreate = this.route.snapshot.queryParamMap.has(CREATE_CHARACTER_QUERY_PARAM);
    effect(() => {
      this.auth.isAuthenticated();
      this.store.loadCharacters(preferCreate);
    });
  }

  enterWorld(): void {
    const sheet = this.store.activeSheet();
    if (!sheet) return;
    if (this.auth.isAuthenticated()) {
      this.roster.select(sheet.id);
    }
    void this.router.navigateByUrl(WORLD_ROUTE);
  }
}
