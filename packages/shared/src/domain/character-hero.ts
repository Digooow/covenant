import type { CharacterBodyModel } from './character-presets';

/**
 * Heróis prontos: cada um é um modelo inteiro (gerado no Tripo, com o esqueleto do kit
 * aplicado no Blender). O jogador escolhe o modelo no Estúdio; as animações são as do kit.
 */
export const CHARACTER_HERO_BASE_URL = '/assets/game/models/heroi';

export const CHARACTER_HERO_MODELS = ['homem-a', 'mulher-a', 'aventureiro-a'] as const;
export type CharacterHeroModel = (typeof CHARACTER_HERO_MODELS)[number];

export interface CharacterHeroMeta {
  readonly key: CharacterHeroModel;
  readonly label: string;
  readonly bodyModel: CharacterBodyModel;
  /** Cabelo pintado na própria textura do Tripo: o kit não põe cabelo por cima. */
  readonly ownHair: boolean;
}

const HERO_META: readonly (readonly [CharacterHeroModel, string, CharacterBodyModel, boolean])[] = [
  ['homem-a', 'Homem A', 'male', false],
  ['mulher-a', 'Mulher A', 'female', false],
  ['aventureiro-a', 'Aventureiro A', 'male', true],
];

export const CHARACTER_HERO_META: readonly CharacterHeroMeta[] = HERO_META.map(
  ([key, label, bodyModel, ownHair]) => ({ key, label, bodyModel, ownHair }),
);

export function characterHeroFile(model: CharacterHeroModel): string {
  return `${CHARACTER_HERO_BASE_URL}/chr_heroi_${model}.glb`;
}

export function characterHeroesFor(bodyModel: CharacterBodyModel): CharacterHeroMeta[] {
  return CHARACTER_HERO_META.filter((hero) => hero.bodyModel === bodyModel);
}
