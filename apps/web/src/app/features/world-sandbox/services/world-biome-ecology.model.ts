import {
  type BiomeWeights,
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  WORLD_BIOMES,
  periodicValueNoise,
} from '@covenant/shared';
import type { TerrainBlendLayer, TerrainSplatWeights } from './world-terrain-layers';

export const SCENERY_KINDS = [
  'tree',
  'pine',
  'rock',
  'boulder',
  'bush',
  'fern',
  'grass',
  'tallGrass',
  'reed',
  'flowers',
  'deadTree',
] as const;
export type SceneryKind = (typeof SCENERY_KINDS)[number];

export type PropOdds = readonly (readonly [SceneryKind, number])[];

/** Densidades do tapete (0..1 do perfil): grama, parte seca, flores e samambaias. */
export type BiomeCarpet = readonly [grass: number, dryness: number, flowers: number, ferns: number];

export interface BiomeEcology {
  readonly carpet: BiomeCarpet;
  readonly props: PropOdds;
  readonly cover: PropOdds;
  readonly coverRolls: number;
  /** Fração do bioma coberta por bosquetes onde árvores e arbustos podem nascer. */
  readonly groves: number;
  /** Camada que cobre todo o chão que sobra (sem grama por baixo). */
  readonly bareGround: TerrainBlendLayer | null;
}

const ecology = (
  carpet: BiomeCarpet,
  props: PropOdds,
  [cover, coverRolls]: readonly [PropOdds, number],
  groves: number,
  bareGround: TerrainBlendLayer | null = null,
): BiomeEcology => ({ carpet, props, cover, coverRolls, groves, bareGround });

const NO_COVER: readonly [PropOdds, number] = [[], 0];

export const BIOME_ECOLOGY: Readonly<Record<WorldBiome, BiomeEcology>> = {
  campo: ecology(
    [1, 0.08, 0, 0],
    [
      ['tree', 0.35],
      ['bush', 0.25],
    ],
    [[['grass', 0.2]], 1],
    0.12,
  ),
  campoFlorido: ecology([0.85, 0, 1, 0], [], [[['flowers', 0.5]], 2], 0),
  floresta: ecology(
    [0.3, 0, 0, 1],
    [
      ['tree', 0.5],
      ['pine', 0.28],
      ['bush', 0.1],
    ],
    [
      [
        ['fern', 0.35],
        ['bush', 0.05],
      ],
      2,
    ],
    0.9,
  ),
  bosque: ecology(
    [0.9, 0.05, 0.06, 0.35],
    [
      ['tree', 0.42],
      ['pine', 0.1],
      ['bush', 0.22],
    ],
    [
      [
        ['grass', 0.25],
        ['fern', 0.1],
      ],
      1,
    ],
    0.42,
  ),
  planicie: ecology([0.75, 0.35, 0, 0], [], [[['grass', 0.15]], 1], 0),
  capimAlto: ecology([0.5, 0.6, 0, 0], [], [[['tallGrass', 0.92]], 8], 0),
  pantano: ecology(
    [0.35, 0, 0, 0.25],
    [
      ['deadTree', 0.06],
      ['bush', 0.12],
    ],
    [[['reed', 0.6]], 3],
    0.3,
  ),
  pedreira: ecology(
    [0, 0, 0, 0],
    [
      ['boulder', 0.12],
      ['rock', 0.22],
    ],
    NO_COVER,
    0,
    'cascalho',
  ),
  deserto: ecology(
    [0, 0, 0, 0],
    [
      ['rock', 0.03],
      ['boulder', 0.012],
    ],
    NO_COVER,
    0,
    'areia',
  ),
  vulcanico: ecology(
    [0, 0, 0, 0],
    [
      ['boulder', 0.1],
      ['rock', 0.12],
      ['deadTree', 0.01],
    ],
    NO_COVER,
    0,
    'rocha',
  ),
};

export const ECOLOGY_RULES = {
  SHARPEN_POWER: 3,
  SHARPEN_CUTOFF: 0.02,
  TERRITORY_CELL_M: 9,
  TERRITORY_JITTER: 0.5,
  TERRITORY_SALT: 1_409,
  GROVE_CELL_M: 26,
  GROVE_DETAIL_CELL_M: 9,
  GROVE_DETAIL_SHARE: 0.3,
  GROVE_SALT: 1_427,
  GROVE_FADE: 0.08,
  GROVE_NOISE_MEDIAN: 0.5,
  GROVE_QUANTILE_SPREAD: 0.54,
  EDGE_START: 0.4,
  EDGE_FULL: 0.8,
  SOIL_MIN_FOR_PLANTS: 0.6,
  BARE_MIN_FOR_STONES: 0.35,
  CARPET_SOIL_START: 0.3,
  CARPET_SOIL_FULL: 0.8,
} as const;

type Substrate = 'soil' | 'bare' | 'any';

const KIND_SUBSTRATE: Readonly<Record<SceneryKind, Substrate>> = {
  tree: 'soil',
  pine: 'soil',
  bush: 'soil',
  fern: 'soil',
  grass: 'soil',
  tallGrass: 'soil',
  reed: 'soil',
  flowers: 'soil',
  rock: 'bare',
  boulder: 'bare',
  deadTree: 'any',
};

const GROVE_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'bush']);
const EDGE_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'boulder']);

const BARE_LAYERS: readonly TerrainBlendLayer[] = [
  'rocha',
  'areia',
  'caminho',
  'chao-pedras',
  'cascalho',
  'terra-rachada',
];

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Estreita a faixa de transição: cada ponto fica com um ou dois biomes, nunca uma sopa. */
export function sharpenBiomeWeights(weights: BiomeWeights): BiomeWeights {
  const { SHARPEN_POWER, SHARPEN_CUTOFF } = ECOLOGY_RULES;
  const raised = WORLD_BIOMES.map((biome) => {
    const value = weights[biome] ** SHARPEN_POWER;
    return value < SHARPEN_CUTOFF ? 0 : value;
  });
  const total = raised.reduce((sum, value) => sum + value, 0) || 1;
  return Object.fromEntries(
    WORLD_BIOMES.map((biome, index) => [biome, (raised[index] ?? 0) / total]),
  ) as BiomeWeights;
}

/** Dono do ponto: o bioma mais forte, com borda recortada em manchas de ~9 m. */
export function territoryBiome(
  layout: WorldMapLayout,
  point: PlanarPoint,
  weights: BiomeWeights,
): WorldBiome {
  const { TERRITORY_CELL_M, TERRITORY_JITTER, TERRITORY_SALT } = ECOLOGY_RULES;
  let owner: WorldBiome = 'campo';
  let best = -1;
  WORLD_BIOMES.forEach((biome, index) => {
    const weight = weights[biome];
    if (weight <= 0) return;
    const wobble = periodicValueNoise(layout, point, TERRITORY_CELL_M, TERRITORY_SALT + index);
    const score = weight * (1 + (wobble - 0.5) * TERRITORY_JITTER);
    if (score > best) {
      best = score;
      owner = biome;
    }
  });
  return owner;
}

export function groveMaskAt(layout: WorldMapLayout, point: PlanarPoint, groves: number): number {
  if (groves <= 0) return 0;
  const rules = ECOLOGY_RULES;
  const broad = periodicValueNoise(layout, point, rules.GROVE_CELL_M, rules.GROVE_SALT);
  const detail = periodicValueNoise(layout, point, rules.GROVE_DETAIL_CELL_M, rules.GROVE_SALT + 1);
  const value = broad * (1 - rules.GROVE_DETAIL_SHARE) + detail * rules.GROVE_DETAIL_SHARE;
  // O ruído misturado se concentra no meio; o espalhamento converte a fração de área em limiar.
  const median = rules.GROVE_NOISE_MEDIAN;
  const threshold = median + (median - groves) * rules.GROVE_QUANTILE_SPREAD;
  return smoothstep(threshold - rules.GROVE_FADE, threshold + rules.GROVE_FADE, value);
}

export function bareShare(weights: TerrainSplatWeights): number {
  return Math.min(
    1,
    BARE_LAYERS.reduce((sum, layer) => sum + weights[layer], 0),
  );
}

export function carpetSoil(weights: TerrainSplatWeights): number {
  const rules = ECOLOGY_RULES;
  return (
    1 - smoothstep(1 - rules.CARPET_SOIL_FULL, 1 - rules.CARPET_SOIL_START, bareShare(weights))
  );
}

export function blendCarpet(weights: BiomeWeights): BiomeCarpet {
  const sum = [0, 0, 0, 0];
  for (const biome of WORLD_BIOMES) {
    const weight = weights[biome];
    if (weight <= 0) continue;
    BIOME_ECOLOGY[biome].carpet.forEach((value, index) => {
      sum[index] = (sum[index] ?? 0) + value * weight;
    });
  }
  return [sum[0] ?? 0, sum[1] ?? 0, sum[2] ?? 0, sum[3] ?? 0];
}

export interface PlacementSite {
  readonly kind: SceneryKind;
  readonly ownerWeight: number;
  readonly grove: number;
}

/** Chance (0..1) de um elemento ficar de pé pelas regras de bosquete e de borda do bioma. */
export function standFitness(site: PlacementSite): number {
  const rules = ECOLOGY_RULES;
  const grove = GROVE_KINDS.has(site.kind) ? site.grove : 1;
  const edge = EDGE_KINDS.has(site.kind)
    ? smoothstep(rules.EDGE_START, rules.EDGE_FULL, site.ownerWeight)
    : 1;
  return grove * edge;
}

/** Plantas só em terra e pedras só em chão de pedra; o chão só é lido quando importa. */
export function fitsSubstrate(kind: SceneryKind, readBare: () => number): boolean {
  const substrate = KIND_SUBSTRATE[kind];
  if (substrate === 'any') return true;
  const bare = readBare();
  if (substrate === 'soil') return 1 - bare >= ECOLOGY_RULES.SOIL_MIN_FOR_PLANTS;
  return bare >= ECOLOGY_RULES.BARE_MIN_FOR_STONES;
}
