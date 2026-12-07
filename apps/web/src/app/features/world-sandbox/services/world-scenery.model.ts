import {
  type WorldMapLayout,
  hexCenter,
  hexTerrainHeight,
  isInsidePlaza,
  sampleSurfaceHeight,
  wrapIndex,
} from '@covenant/shared';
import { type ChunkKey, chunkHexes, tileHash } from './world-hex-chunk.model';

export type SceneryKind = 'tree' | 'rock';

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
  TREE_MIN_HEIGHT_M: 0.75,
  JITTER_M: 0.8,
  TREE_SCALE_RANGE: [0.8, 1.45],
  ROCK_SCALE_RANGE: [0.55, 1.35],
  VARIANT_COUNT: 2,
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

function kindFor(roll: number, height: number, layout: WorldMapLayout): SceneryKind | null {
  const rules = WORLD_SCENERY_RULES;
  if (roll < rules.TREE_CHANCE) return height >= rules.TREE_MIN_HEIGHT_M ? 'tree' : null;
  if (roll < rules.TREE_CHANCE + rules.ROCK_CHANCE)
    return height > layout.waterLevelM ? 'rock' : null;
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
    const scaleRange =
      kind === 'tree' ? WORLD_SCENERY_RULES.TREE_SCALE_RANGE : WORLD_SCENERY_RULES.ROCK_SCALE_RANGE;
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
