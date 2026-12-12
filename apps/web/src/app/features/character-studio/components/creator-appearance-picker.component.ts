import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  CHARACTER_HAIR_COLORS,
  CHARACTER_HAIR_COLOR_HEX,
  CHARACTER_HAIR_COLOR_LABELS,
  CHARACTER_HAIR_STYLES,
  CHARACTER_HAIR_STYLE_LABELS,
  CHARACTER_OUTFIT_STYLE_LABELS,
  CHARACTER_SKIN_TONES,
  CHARACTER_SKIN_TONE_HEX,
  CHARACTER_SKIN_TONE_LABELS,
  type CharacterHairColor,
  type CharacterSkinTone,
  cycleCharacterChoice,
  characterOutfitChoices,
  CHARACTER_HERO_META,
} from '@covenant/shared';
import { AudioEngineService } from '../../../core/audio/audio-engine.service';
import { CharacterStudioStore } from '../services/character-studio.store';

interface AppearanceSwatch<T extends string> {
  readonly key: T;
  readonly label: string;
  readonly hex: string;
}

function swatches<T extends string>(
  keys: readonly T[],
  labels: Readonly<Record<T, string>>,
  hexes: Readonly<Record<T, string>>,
): readonly AppearanceSwatch<T>[] {
  return keys.map((key) => ({ key, label: labels[key], hex: hexes[key] }));
}

@Component({
  selector: 'cov-creator-appearance-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './creator-appearance-picker.component.html',
  styleUrl: './creator-appearance-picker.component.scss',
})
export class CreatorAppearancePickerComponent {
  readonly store = inject(CharacterStudioStore);
  private readonly audioEngine = inject(AudioEngineService);

  readonly skinSwatches = swatches(
    CHARACTER_SKIN_TONES,
    CHARACTER_SKIN_TONE_LABELS,
    CHARACTER_SKIN_TONE_HEX,
  );
  readonly hairSwatches = swatches(
    CHARACTER_HAIR_COLORS,
    CHARACTER_HAIR_COLOR_LABELS,
    CHARACTER_HAIR_COLOR_HEX,
  );
  readonly hairStyleLabels = CHARACTER_HAIR_STYLE_LABELS;
  readonly outfitLabels = CHARACTER_OUTFIT_STYLE_LABELS;
  readonly heroHasOwnHair = computed(() => {
    const heroModel = this.store.draftAppearance().heroModel;
    return CHARACTER_HERO_META.some((hero) => hero.key === heroModel && hero.ownHair);
  });

  onSkinSelect(skinTone: CharacterSkinTone): void {
    this.store.updateAppearance({ skinTone });
    this.audioEngine.playUiTone('click');
  }

  onHairColorSelect(hairColor: CharacterHairColor): void {
    this.store.updateAppearance({ hairColor });
    this.audioEngine.playUiTone('click');
  }

  onHairStyleStep(step: number): void {
    const current = this.store.draftAppearance().hairStyle;
    this.store.updateAppearance({
      hairStyle: cycleCharacterChoice(CHARACTER_HAIR_STYLES, current, step),
    });
    this.audioEngine.playUiTone('click');
  }

  onOutfitStep(step: number): void {
    const current = this.store.draftAppearance().outfitStyle;
    this.store.updateAppearance({
      outfitStyle: cycleCharacterChoice(
        characterOutfitChoices(this.store.draftAppearance().heroModel),
        current,
        step,
      ),
    });
    this.audioEngine.playUiTone('click');
  }
}
