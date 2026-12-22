import type { SeasonWeights } from '@covenant/shared';
import treeData from './world-tree-procedural.data.json';
import { TREE_SPECIES, type TreeSpeciesKey } from './world-tree-skeleton.model';

/**
 * Modo de teste e estação das árvores procedurais (doc 36). Com `?arvores=procedural`
 * cada vaga de árvore do sorteio vira uma procedural com a mesma altura, então cartazes
 * do horizonte e colisões continuam iguais. `?folhagem=verao|flor|inverno` trava a
 * folhagem para comparar; sem ele, segue a estação real do lugar.
 */
export const FOLIAGE_LOOKS = ['verao', 'flor', 'inverno'] as const;
export type FoliageLook = (typeof FOLIAGE_LOOKS)[number];

export interface ProceduralTreeMode {
  readonly look: FoliageLook | null;
}

export const PROCEDURAL_TREE_PARAM = {
  MODE: 'arvores',
  MODE_ON: 'procedural',
  LOOK: 'folhagem',
} as const;
export const PROCEDURAL_MATERIAL_PREFIX = 'arvore-proc';
export const PROCEDURAL_SWAY_M = treeData.rules.swayM;

/** Folha e flor visíveis (0 a 1): fração dos cards que aparecem. */
export type CardAmounts = readonly [leaf: number, bloom: number];

const isLook = (value: string | null): value is FoliageLook =>
  value !== null && (FOLIAGE_LOOKS as readonly string[]).includes(value);

export function readProceduralTreeMode(search: string): ProceduralTreeMode | null {
  const params = new URLSearchParams(search);
  if (params.get(PROCEDURAL_TREE_PARAM.MODE) !== PROCEDURAL_TREE_PARAM.MODE_ON) return null;
  const look = params.get(PROCEDURAL_TREE_PARAM.LOOK);
  return { look: isLook(look) ? look : null };
}

const SLOT_SPECIES: readonly TreeSpeciesKey[] = ['carvalho', 'ipe'];

/** Espécie e variação procedural da vaga `index` do sorteio de árvores. */
export function proceduralSlot(index: number): { key: TreeSpeciesKey; variant: number } {
  return { key: SLOT_SPECIES[index % SLOT_SPECIES.length] ?? 'carvalho', variant: index };
}

const blooms = (key: TreeSpeciesKey): boolean => TREE_SPECIES[key].bloomCell >= 0;

/** Folhagem travada do modo de teste. O ipê floresce sem folhas, como na natureza. */
export function cardAmountsForLook(key: TreeSpeciesKey, look: FoliageLook): CardAmounts {
  if (look === 'verao') return [1, 0];
  if (look === 'inverno') return [0, 0];
  return blooms(key) ? [0.06, 1] : [0, 0];
}

const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1);

/**
 * Folhagem pela estação real: as caducifólias perdem as folhas no outono e ficam peladas
 * no inverno; o ipê fica sem folhas e cheio de flores no fim do inverno.
 */
export function cardAmountsForSeason(key: TreeSpeciesKey, weights: SeasonWeights): CardAmounts {
  if (blooms(key)) return [clamp01(1 - weights.winter * 1.1), clamp01(weights.winter * 1.4 - 0.2)];
  return [clamp01(1 - weights.winter * 1.15 - weights.autumn * 0.45), 0];
}

/** Espécie gravada no nome do material (`arvore-proc-<espécie>-...`). */
export function speciesFromMaterialName(name: string): TreeSpeciesKey | null {
  const prefix = `${PROCEDURAL_MATERIAL_PREFIX}-`;
  if (!name.startsWith(prefix)) return null;
  const key = name.slice(prefix.length).split('-')[0] ?? '';
  return key in TREE_SPECIES ? (key as TreeSpeciesKey) : null;
}
