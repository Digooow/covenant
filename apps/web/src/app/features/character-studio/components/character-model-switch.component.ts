import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CHARACTER_HERO_META, type CharacterSheet } from '@covenant/shared';
import {
  CharacterModelSwitchStore,
  type CharacterModelChoice,
  KIT_MODEL_KEY,
  currentModelChoice,
} from '../services/character-model-switch.store';

interface ModelOption {
  readonly key: CharacterModelChoice;
  readonly label: string;
}

const MODEL_OPTIONS: readonly ModelOption[] = [
  { key: KIT_MODEL_KEY, label: 'Personalizável' },
  ...CHARACTER_HERO_META.map((hero) => ({ key: hero.key, label: hero.label })),
];

/** Troca o modelo 3D de um personagem salvo (heróis prontos ou kit personalizável). */
@Component({
  selector: 'cov-character-model-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './character-model-switch.component.html',
  styleUrl: './character-model-switch.component.scss',
})
export class CharacterModelSwitchComponent {
  readonly store = inject(CharacterModelSwitchStore);
  readonly character = input.required<CharacterSheet>();

  readonly options = MODEL_OPTIONS;
  readonly selected = computed(() => currentModelChoice(this.character().appearance));

  choose(choice: CharacterModelChoice): void {
    this.store.switchModel(this.character(), choice);
  }
}
