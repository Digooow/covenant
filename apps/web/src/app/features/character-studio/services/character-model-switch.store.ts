import { Injectable, inject, signal } from '@angular/core';
import {
  CHARACTER_HERO_META,
  type CharacterAppearance,
  type CharacterHeroModel,
  type CharacterSheet,
  outfitForModelChange,
} from '@covenant/shared';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { CharacterApiClient } from '../../../core/http/character-api.client';
import { ActiveCharacterStore } from '../../../core/stores/active-character.store';

/** Chave do botão "Personalizável" (volta ao kit de peças). */
export const KIT_MODEL_KEY = 'kit';
export type CharacterModelChoice = CharacterHeroModel | typeof KIT_MODEL_KEY;

const SWITCH_ERROR_FALLBACK = 'Não foi possível trocar o modelo do personagem.';

export interface ModelSwitchFeedback {
  readonly tone: 'success' | 'error';
  readonly message: string;
}

/** Troca o modelo (herói pronto ou kit personalizável) de um personagem já salvo. */
export function appearanceForModel(
  current: CharacterAppearance,
  choice: CharacterModelChoice,
): CharacterAppearance {
  if (choice === KIT_MODEL_KEY) {
    return {
      ...current,
      heroModel: null,
      outfitStyle: outfitForModelChange(current.outfitStyle, null),
    };
  }
  const hero = CHARACTER_HERO_META.find((meta) => meta.key === choice);
  return {
    ...current,
    heroModel: choice,
    bodyModel: hero?.bodyModel ?? current.bodyModel,
    outfitStyle: outfitForModelChange(current.outfitStyle, choice),
  };
}

export function currentModelChoice(appearance: CharacterAppearance): CharacterModelChoice {
  return appearance.heroModel ?? KIT_MODEL_KEY;
}

@Injectable({ providedIn: 'root' })
export class CharacterModelSwitchStore {
  private readonly api = inject(CharacterApiClient);
  private readonly roster = inject(ActiveCharacterStore);

  private readonly pendingSignal = signal<CharacterModelChoice | null>(null);
  private readonly feedbackSignal = signal<ModelSwitchFeedback | null>(null);

  readonly pending = this.pendingSignal.asReadonly();
  readonly feedback = this.feedbackSignal.asReadonly();

  switchModel(sheet: CharacterSheet, choice: CharacterModelChoice): void {
    if (this.pendingSignal() !== null) return;
    if (currentModelChoice(sheet.appearance) === choice) return;
    this.pendingSignal.set(choice);
    this.feedbackSignal.set(null);
    const appearance = appearanceForModel(sheet.appearance, choice);
    this.api.updateAppearance(sheet.id, { appearance }).subscribe({
      next: (updated) => {
        this.roster.upsert(updated);
        this.roster.select(updated.id);
        this.pendingSignal.set(null);
        this.feedbackSignal.set({
          tone: 'success',
          message: `Modelo de ${updated.name} trocado. Ele já entra assim no mundo.`,
        });
      },
      error: (err: unknown) => {
        this.pendingSignal.set(null);
        this.feedbackSignal.set({
          tone: 'error',
          message: extractApiErrorMessage(err, SWITCH_ERROR_FALLBACK),
        });
      },
    });
  }
}
