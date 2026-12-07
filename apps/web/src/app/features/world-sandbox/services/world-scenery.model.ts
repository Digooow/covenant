import {
  type WorldMapLayout,
  hexCenter,
  hexTerrainHeight,
  isInsidePlaza,
  sampleSurfaceHeight,
  wrapIndex,
} from '@covenant/shared';
import { type ChunkKey, chunkHexes, tileHash } from './world-hex-chunk.model';

export type SceneryKind = 'tree' | 'rock' | 'grass' | 'bush';

export interface SceneryPlacement {
  readonly kind: SceneryKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  readonly variant: number;
}

export const WORLD_SCENERY_RULES = {
  TREE_CHANCE: 0.04,
  ROCK_CHANCE: 0.016,
  BUSH_CHANCE: 0.025,
  GRASS_CHANCE: 0.06,
  TREE_MIN_HEIGHT_M: 0.75,
  JITTER_M: 0.8,
  TREE_SCALE_RANGE: [0.8, 1.45],
  ROCK_SCALE_RANGE: [0.55, 1.35],
  BUSH_SCALE_RANGE: [0.8, 1.3],
  GRASS_SCALE_RANGE: [0.9, 1.5],
  VARIANT_COUNT: 12,
} as const;

const SCENERY_SALTS = {
  PICK: 11,
  JITTER_X: 23,
  JITTER_Z: 37,
  SCALE: 41,
  YAW: 53,
  VARIANT: 67,
} as const;
const TAU = Math.PI * 2;

function lerp(range: readonly [number, number], t: number): number {
  return range[0] + (range[1] - range[0]) * t;
}

const SCALE_RANGES: Readonly<Record<SceneryKind, readonly [number, number]>> = {
  tree: WORLD_SCENERY_RULES.TREE_SCALE_RANGE,
  rock: WORLD_SCENERY_RULES.ROCK_SCALE_RANGE,
  bush: WORLD_SCENERY_RULES.BUSH_SCALE_RANGE,
  grass: WORLD_SCENERY_RULES.GRASS_SCALE_RANGE,
};

const KIND_BANDS: readonly (readonly [SceneryKind, number])[] = [
  ['tree', WORLD_SCENERY_RULES.TREE_CHANCE],
  ['rock', WORLD_SCENERY_RULES.ROCK_CHANCE],
  ['bush', WORLD_SCENERY_RULES.BUSH_CHANCE],
  ['grass', WORLD_SCENERY_RULES.GRASS_CHANCE],
];

function minimumHeightFor(kind: SceneryKind, layout: WorldMapLayout): number {
  return kind === 'tree' ? WORLD_SCENERY_RULES.TREE_MIN_HEIGHT_M : layout.waterLevelM;
}

function kindFor(roll: number, height: number, layout: WorldMapLayout): SceneryKind | null {
  let ceiling = 0;
  for (const [kind, chance] of KIND_BANDS) {
    ceiling += chance;
    if (roll < ceiling) return height > minimumHeightFor(kind, layout) ? kind : null;
  }
  return null;
}

export function generateChunkScenery(
  layout: WorldMapLayout,
  key: ChunkKey,
): readonly SceneryPlacement[] {
  const placements: SceneryPlacement[] = [];
  for (const index of chunkHexes(layout, key)) {
    const col = wrapIndex(index.col, layout.columns);
    const row = wrapIndex(index.row, layout.rows);
    const random = (salt: number) =>
      tileHash(col, row, salt + Math.round(layout.terrainSeed * 1000));
    const height = hexTerrainHeight(layout, index.col, index.row);
    const kind = kindFor(random(SCENERY_SALTS.PICK), height, layout);
    if (!kind) continue;
    const center = hexCenter(layout.hexRadiusM, index.col, index.row);
    if (isInsidePlaza(layout, center)) continue;
    const scaleRange = SCALE_RANGES[kind];
    const x = center.x + (random(SCENERY_SALTS.JITTER_X) - 0.5) * WORLD_SCENERY_RULES.JITTER_M * 2;
    const z = center.z + (random(SCENERY_SALTS.JITTER_Z) - 0.5) * WORLD_SCENERY_RULES.JITTER_M * 2;
    placements.push({
      kind,
      x,
      y: sampleSurfaceHeight(layout, { x, z }),
      z,
      scale: lerp(scaleRange, random(SCENERY_SALTS.SCALE)),
      yawRad: random(SCENERY_SALTS.YAW) * TAU,
      variant: Math.floor(random(SCENERY_SALTS.VARIANT) * WORLD_SCENERY_RULES.VARIANT_COUNT),
    });
  }
  return placements;
}
