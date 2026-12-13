import {
  type BiomeWeights,
  type HardwareTier,
  type PlanarPoint,
  type WorldMapLayout,
  sampleBiomeWeights,
  sampleSurfaceHeight,
} from '@covenant/shared';
import { blendCarpet, carpetSoil, sharpenBiomeWeights } from './world-biome-ecology.model';
import {
  type SurfaceGradient,
  splatWeightsAt,
  surfaceGradientAt,
} from './world-terrain-surface.model';

export interface ScatterGrid {
  readonly tileM: number;
  readonly sampleM: number;
  readonly roadM: number;
}

export interface GrassProfile {
  readonly grid: ScatterGrid;
  readonly radiusM: number;
  readonly widen: number;
  readonly clumpsPerM2: number;
  readonly blades: number;
  readonly flowersPerM2: number;
  readonly lowPerM2: number;
  readonly undergrowthPerM2: number;
  readonly shaftChance: number;
}

export const NEAR_GRID: ScatterGrid = { tileM: 8, sampleM: 2, roadM: 1 };
export const FAR_GRID: ScatterGrid = { tileM: 24, sampleM: 4, roadM: 2 };
export const HORIZON_GRID: ScatterGrid = { tileM: 32, sampleM: 4, roadM: 2 };

const nearProfile = (
  [radiusM, clumpsPerM2, blades, lowPerM2]: readonly [number, number, number, number],
  flowerShare: number,
  undergrowthPerM2: number,
  shaftChance: number,
): GrassProfile => ({
  grid: NEAR_GRID,
  radiusM,
  widen: 1,
  clumpsPerM2,
  blades,
  flowersPerM2: GROUND_COVER_RULES.FLOWERS_PER_M2 * flowerShare,
  lowPerM2,
  undergrowthPerM2,
  shaftChance,
});

const farProfile = (
  [radiusM, clumpsPerM2, blades, lowPerM2]: readonly [number, number, number, number],
  flowerShare: number,
  [grid, widen]: readonly [ScatterGrid, number] = [FAR_GRID, GROUND_COVER_RULES.FAR_WIDEN],
): GrassProfile => ({
  grid,
  radiusM,
  widen,
  clumpsPerM2,
  blades,
  flowersPerM2: GROUND_COVER_RULES.FLOWERS_PER_M2 * flowerShare,
  lowPerM2,
  undergrowthPerM2: 0,
  shaftChance: 0,
});

export const GROUND_COVER_RULES = {
  SHORE_MARGIN_M: 0.2,
  FAR_WIDEN: 1.55,
  HORIZON_WIDEN: 2.1,
  CROSSFADE_M: 10,
  FLOWERS_PER_M2: 2.5,
  SHAFT_FOREST_MIN: 0.8,
} as const;

export const GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: nearProfile([48, 16, 14, 9], 1, 0.9, 0.6),
  balanced: nearProfile([34, 11, 11, 6], 0.7, 0.6, 0.35),
  lite: nearProfile([20, 7, 8, 3], 0.45, 0.35, 0),
};

export const FAR_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: farProfile([130, 1.1, 6, 0.6], 0.25),
  balanced: farProfile([85, 0.9, 5, 0.45], 0.18),
  lite: farProfile([45, 0.7, 4, 0.3], 0.12),
};

const horizon = [HORIZON_GRID, GROUND_COVER_RULES.HORIZON_WIDEN] as const;

export const HORIZON_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: farProfile([240, 0.45, 4, 0.3], 0.1, horizon),
  balanced: farProfile([160, 0.35, 4, 0.25], 0.08, horizon),
  lite: farProfile([75, 0.3, 3, 0.2], 0.06, horizon),
};

export interface GroundCover {
  readonly height: number;
  readonly lush: number;
  readonly dry: number;
  readonly forest: number;
  readonly flowers: number;
  readonly bare: number;
  readonly soil: number;
}

export function coverNoise(x: number, z: number, salt: number): number {
  const value = Math.sin(x * 157.31 + z * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

export function groundCoverFromSample(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  gradient: SurfaceGradient,
  biomes: BiomeWeights,
): GroundCover | null {
  if (height < layout.waterLevelM + GROUND_COVER_RULES.SHORE_MARGIN_M) return null;
  const weights = splatWeightsAt(layout, point, height, gradient, biomes);
  const [grass, dryness, flowers, ferns] = blendCarpet(sharpenBiomeWeights(biomes));
  const soil = carpetSoil(weights);
  const carpet = grass * soil;
  return {
    height,
    lush: carpet * (1 - dryness),
    dry: carpet * dryness,
    forest: ferns * soil,
    flowers: flowers * soil,
    bare: Math.max(0, soil - carpet),
    soil,
  };
}

export function groundCoverAt(layout: WorldMapLayout, point: PlanarPoint): GroundCover | null {
  const biomes = sampleBiomeWeights(layout, point);
  const height = sampleSurfaceHeight(layout, point, biomes);
  if (height < layout.waterLevelM + GROUND_COVER_RULES.SHORE_MARGIN_M) return null;
  return groundCoverFromSample(layout, point, height, surfaceGradientAt(layout, point), biomes);
}

export function shaftForestAt(layout: WorldMapLayout, point: PlanarPoint): number {
  const { floresta } = sampleBiomeWeights(layout, point);
  return floresta > GROUND_COVER_RULES.SHAFT_FOREST_MIN ? floresta : 0;
}
