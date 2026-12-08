import {
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  hexCenter,
  hexTerrainHeight,
  isInsidePlaza,
  pickBiome,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  sampleTrailWeight,
  wrapIndex,
} from '@covenant/shared';
import { type ChunkKey, chunkHexes, tileHash } from './world-hex-chunk.model';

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

export interface SceneryPlacement {
  readonly kind: SceneryKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  readonly variant: number;
}

type PropOdds = readonly (readonly [SceneryKind, number])[];

interface BiomeFlora {
  readonly props: PropOdds;
  readonly cover: PropOdds;
  readonly coverRolls: number;
}

export const BIOME_FLORA: Readonly<Record<WorldBiome, BiomeFlora>> = {
  campo: {
    props: [
      ['tree', 0.02],
      ['bush', 0.03],
      ['rock', 0.01],
      ['flowers', 0.05],
    ],
    cover: [
      ['grass', 0.22],
      ['flowers', 0.14],
    ],
    coverRolls: 1,
  },
  campoFlorido: {
    props: [
      ['flowers', 0.3],
      ['bush', 0.02],
    ],
    cover: [
      ['flowers', 0.55],
      ['grass', 0.3],
    ],
    coverRolls: 3,
  },
  floresta: {
    props: [
      ['tree', 0.48],
      ['pine', 0.26],
      ['bush', 0.12],
      ['fern', 0.06],
      ['rock', 0.02],
    ],
    cover: [
      ['fern', 0.3],
      ['flowers', 0.12],
      ['grass', 0.12],
      ['bush', 0.06],
    ],
    coverRolls: 2,
  },
  bosque: {
    props: [
      ['tree', 0.12],
      ['pine', 0.04],
      ['bush', 0.06],
      ['flowers', 0.06],
      ['rock', 0.01],
    ],
    cover: [
      ['grass', 0.3],
      ['flowers', 0.2],
      ['fern', 0.06],
    ],
    coverRolls: 2,
  },
  planicie: {
    props: [
      ['tree', 0.004],
      ['bush', 0.01],
      ['rock', 0.006],
    ],
    cover: [['grass', 0.16]],
    coverRolls: 1,
  },
  capimAlto: {
    props: [
      ['tree', 0.006],
      ['bush', 0.02],
    ],
    cover: [
      ['tallGrass', 0.9],
      ['grass', 0.08],
    ],
    coverRolls: 8,
  },
  pantano: {
    props: [
      ['deadTree', 0.06],
      ['bush', 0.04],
      ['fern', 0.06],
    ],
    cover: [
      ['reed', 0.6],
      ['fern', 0.12],
    ],
    coverRolls: 3,
  },
  pedreira: {
    props: [
      ['boulder', 0.12],
      ['rock', 0.2],
      ['bush', 0.015],
    ],
    cover: [['grass', 0.05]],
    coverRolls: 1,
  },
  deserto: {
    props: [
      ['rock', 0.03],
      ['boulder', 0.012],
    ],
    cover: [],
    coverRolls: 0,
  },
  vulcanico: {
    props: [
      ['boulder', 0.1],
      ['rock', 0.12],
      ['deadTree', 0.01],
    ],
    cover: [],
    coverRolls: 0,
  },
};

export const WORLD_SCENERY_RULES = {
  TREE_MIN_HEIGHT_M: 0.75,
  JITTER_M: 0.8,
  COVER_SPREAD_M: 2.2,
  TRAIL_CLEARANCE: 0.2,
  VARIANT_COUNT: 12,
} as const;

const SCALE_RANGES: Readonly<Record<SceneryKind, readonly [number, number]>> = {
  tree: [0.8, 1.45],
  pine: [0.85, 1.5],
  rock: [0.55, 1.35],
  boulder: [1.6, 2.8],
  bush: [0.8, 1.3],
  fern: [0.8, 1.3],
  grass: [0.9, 1.6],
  tallGrass: [1.8, 2.8],
  reed: [1.6, 2.6],
  deadTree: [0.7, 1.1],
  flowers: [1.1, 1.8],
};

const TALL_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine']);

const SCENERY_SALTS = {
  BIOME: 5,
  PICK: 11,
  JITTER_X: 23,
  JITTER_Z: 37,
  SCALE: 41,
  YAW: 53,
  VARIANT: 67,
  COVER_STRIDE: 101,
} as const;
const TAU = Math.PI * 2;

type HexRandom = (salt: number) => number;

function lerp(range: readonly [number, number], t: number): number {
  return range[0] + (range[1] - range[0]) * t;
}

function rollKind(odds: PropOdds, roll: number): SceneryKind | null {
  let ceiling = 0;
  for (const [kind, chance] of odds) {
    ceiling += chance;
    if (roll < ceiling) return kind;
  }
  return null;
}

function fitsHeight(kind: SceneryKind, height: number, layout: WorldMapLayout): boolean {
  const minimum = TALL_KINDS.has(kind) ? WORLD_SCENERY_RULES.TREE_MIN_HEIGHT_M : layout.waterLevelM;
  return height > minimum;
}

function placementAt(
  layout: WorldMapLayout,
  kind: SceneryKind,
  point: PlanarPoint,
  random: HexRandom,
  salt: number,
): SceneryPlacement | null {
  if (isInsidePlaza(layout, point)) return null;
  if (sampleTrailWeight(layout, point) > WORLD_SCENERY_RULES.TRAIL_CLEARANCE) return null;
  return {
    kind,
    x: point.x,
    y: sampleSurfaceHeight(layout, point),
    z: point.z,
    scale: lerp(SCALE_RANGES[kind], random(SCENERY_SALTS.SCALE + salt)),
    yawRad: random(SCENERY_SALTS.YAW + salt) * TAU,
    variant: Math.floor(random(SCENERY_SALTS.VARIANT + salt) * WORLD_SCENERY_RULES.VARIANT_COUNT),
  };
}

function scatter(center: PlanarPoint, random: HexRandom, salt: number, spreadM: number) {
  return {
    x: center.x + (random(SCENERY_SALTS.JITTER_X + salt) - 0.5) * spreadM * 2,
    z: center.z + (random(SCENERY_SALTS.JITTER_Z + salt) - 0.5) * spreadM * 2,
  };
}

function hexPlacements(
  layout: WorldMapLayout,
  center: PlanarPoint,
  height: number,
  random: HexRandom,
): SceneryPlacement[] {
  const biome = pickBiome(sampleBiomeWeights(layout, center), random(SCENERY_SALTS.BIOME));
  const flora = BIOME_FLORA[biome];
  const rolls: (readonly [SceneryKind | null, number, number])[] = [
    [rollKind(flora.props, random(SCENERY_SALTS.PICK)), 0, WORLD_SCENERY_RULES.JITTER_M],
    ...Array.from({ length: flora.coverRolls }, (_, index) => {
      const salt = SCENERY_SALTS.COVER_STRIDE * (index + 1);
      const kind = rollKind(flora.cover, random(SCENERY_SALTS.PICK + salt));
      return [kind, salt, WORLD_SCENERY_RULES.COVER_SPREAD_M] as const;
    }),
  ];
  return rolls.flatMap(([kind, salt, spreadM]) => {
    if (!kind || !fitsHeight(kind, height, layout)) return [];
    const placement = placementAt(
      layout,
      kind,
      scatter(center, random, salt, spreadM),
      random,
      salt,
    );
    return placement ? [placement] : [];
  });
}

export function generateChunkScenery(
  layout: WorldMapLayout,
  key: ChunkKey,
): readonly SceneryPlacement[] {
  const seedSalt = Math.round(layout.terrainSeed * 1000);
  return chunkHexes(layout, key).flatMap((index) => {
    const col = wrapIndex(index.col, layout.columns);
    const row = wrapIndex(index.row, layout.rows);
    const random: HexRandom = (salt) => tileHash(col, row, salt + seedSalt);
    const height = hexTerrainHeight(layout, index.col, index.row);
    if (height <= layout.waterLevelM) return [];
    return hexPlacements(
      layout,
      hexCenter(layout.hexRadiusM, index.col, index.row),
      height,
      random,
    );
  });
}
