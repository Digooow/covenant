import type { CharacterBodyModel } from './character-presets';

/**
 * Heróis prontos: cada um é um modelo inteiro gerado no Tripo. O jogador escolhe o modelo no
 * Estúdio. Os heróis com `ownRig` entram como o Tripo entregou: esqueleto e animações do próprio
 * Tripo, sem peças do kit. Os demais usam o esqueleto e as animações do kit.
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
  /** Esqueleto e animações (parado, andar, correr) feitos pelo próprio Tripo, dentro do arquivo. */
  readonly ownRig: boolean;
}

type HeroMetaRow = readonly [CharacterHeroModel, string, CharacterBodyModel, boolean, boolean];

const HERO_META: readonly HeroMetaRow[] = [
  ['homem-a', 'Homem A', 'male', false, false],
  ['mulher-a', 'Mulher A', 'female', false, false],
  ['aventureiro-a', 'Aventureiro A', 'male', true, true],
];

export const CHARACTER_HERO_META: readonly CharacterHeroMeta[] = HERO_META.map(
  ([key, label, bodyModel, ownHair, ownRig]) => ({ key, label, bodyModel, ownHair, ownRig }),
);

export function characterHeroFile(model: CharacterHeroModel): string {
  return `${CHARACTER_HERO_BASE_URL}/chr_heroi_${model}.glb`;
}

export function characterHeroesFor(bodyModel: CharacterBodyModel): CharacterHeroMeta[] {
  return CHARACTER_HERO_META.filter((hero) => hero.bodyModel === bodyModel);
}

export function characterHeroMeta(
  model: CharacterHeroModel | null | undefined,
): CharacterHeroMeta | undefined {
  return CHARACTER_HERO_META.find((hero) => hero.key === model);
}
