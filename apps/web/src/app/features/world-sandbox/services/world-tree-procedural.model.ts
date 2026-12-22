import type { SeasonWeights } from '@covenant/shared';
import treeData from './world-tree-procedural.data.json';
import { TREE_SPECIES, type TreeSpeciesKey } from './world-tree-skeleton.model';

/**
 * Modo de teste e estação das árvores procedurais (doc 36). Com `?arvores=procedural`
 * cada vaga de árvore do sorteio vira uma procedural com a mesma altura, então cartazes
 * do horizonte e colisões continuam iguais. `?folhagem=verao|outono|flor|inverno` trava a
 * folhagem para comparar; sem ele, segue a estação real do lugar.
 */
export const FOLIAGE_LOOKS = ['verao', 'outono', 'flor', 'inverno'] as const;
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
/** Balanço do topo (m), velocidade da queda das folhas (m/s) e quanto o vento as leva (m). */
export const PROCEDURAL_CARD_MOTION = [
  treeData.rules.swayM,
  treeData.rules.fallSpeedMps,
  treeData.rules.fallDriftM,
] as const;

/** Fração (0 a 1) que aparece de folhas na copa, flores, folhas caindo e folhas no chão. */
export type CardAmounts = readonly [leaf: number, bloom: number, fall: number, litter: number];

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

const blooms = (key: TreeSpeciesKey): boolean => TREE_SPECIES[key].bloomCells.length > 0;

const LOOK_AMOUNTS: Readonly<Record<FoliageLook, readonly [CardAmounts, CardAmounts]>> = {
  verao: [
    [1, 0, 0.06, 0.15],
    [1, 0, 0.06, 0.15],
  ],
  outono: [
    [0.55, 0, 1, 1],
    [0.7, 0, 0.8, 0.8],
  ],
  flor: [
    [0, 0, 0, 0.9],
    [0.06, 1, 0.15, 0.5],
  ],
  inverno: [
    [0, 0, 0, 0.9],
    [0, 0, 0, 0.5],
  ],
};

/** Folhagem travada do modo de teste. O ipê floresce sem folhas, como na natureza. */
export function cardAmountsForLook(key: TreeSpeciesKey, look: FoliageLook): CardAmounts {
  const [plain, flowering] = LOOK_AMOUNTS[look];
  return blooms(key) ? flowering : plain;
}

const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1);

/**
 * Folhagem pela estação real: as caducifólias amarelam, soltam folhas e forram o chão no
 * outono e ficam peladas no inverno; o ipê perde as folhas no inverno e floresce sem elas,
 * soltando flores que cobrem o chão de amarelo.
 */
export function cardAmountsForSeason(key: TreeSpeciesKey, w: SeasonWeights): CardAmounts {
  if (blooms(key)) {
    return [
      clamp01(1 - w.winter * 1.1),
      clamp01(w.winter * 1.4 - 0.2),
      clamp01(w.autumn * 0.8 + w.winter * 0.3 + 0.04),
      clamp01(w.autumn * 0.7 + w.winter * 0.6 + 0.15),
    ];
  }
  return [
    clamp01(1 - w.winter * 1.15 - w.autumn * 0.45),
    0,
    clamp01(w.autumn * 1.2 + (w.spring + w.summer) * 0.06),
    clamp01(w.autumn * 1.1 + w.winter * 0.9 + w.spring * 0.3 + w.summer * 0.15),
  ];
}

/** Espécie gravada no nome do material (`arvore-proc-<espécie>-...`). */
export function speciesFromMaterialName(name: string): TreeSpeciesKey | null {
  const prefix = `${PROCEDURAL_MATERIAL_PREFIX}-`;
  if (!name.startsWith(prefix)) return null;
  const key = name.slice(prefix.length).split('-')[0] ?? '';
  return key in TREE_SPECIES ? (key as TreeSpeciesKey) : null;
}
