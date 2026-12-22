import {
  type BiomeWeights,
  type HardwareTier,
  type PlanarPoint,
  type WorldMapLayout,
  sampleBiomeWeights,
} from '@covenant/shared';
import { blendCarpet, carpetSoil, sharpenBiomeWeights } from './world-biome-ecology.model';
import { type SurfaceGradient, splatWeightsAt } from './world-terrain-surface.model';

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
  /** Matinhos rasteiros (trevo e folhagem baixa) por m², só no anel perto da câmera. */
  readonly weedsPerM2: number;
}

export const NEAR_GRID: ScatterGrid = { tileM: 8, sampleM: 2, roadM: 1 };
export const FAR_GRID: ScatterGrid = { tileM: 24, sampleM: 4, roadM: 2 };
const HORIZON_GRID: ScatterGrid = { tileM: 32, sampleM: 4, roadM: 2 };

const nearProfile = (
  [radiusM, clumpsPerM2, blades, lowPerM2]: readonly [number, number, number, number],
  flowerShare: number,
  undergrowthPerM2: number,
  [shaftChance, weedsPerM2]: readonly [number, number],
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
  weedsPerM2,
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
  weedsPerM2: 0,
});

export const GROUND_COVER_RULES = {
  SHORE_MARGIN_M: 0.2,
  FAR_WIDEN: 1,
  HORIZON_WIDEN: 1,
  CROSSFADE_M: 14,
  FLOWERS_PER_M2: 2.8,
  SHAFT_FOREST_MIN: 0.8,
} as const;

export const GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: nearProfile([64, 16, 15, 10], 1.15, 0.9, [0.6, 3.2]),
  balanced: nearProfile([48, 12, 12, 7], 0.85, 0.65, [0.35, 2.4]),
  lite: nearProfile([30, 8, 10, 4], 0.45, 0.35, [0, 1.2]),
};

/** A grama fina e densa de perto do herói vai até `radiusM - 6` m do herói, voando ou não. */
export const CLOSE_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: nearProfile([36, 34, 10, 16], 0, 0, [0, 0]),
  balanced: nearProfile([28, 26, 8, 12], 0, 0, [0, 0]),
  lite: nearProfile([20, 18, 6, 8], 0, 0, [0, 0]),
};

export const FAR_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: farProfile([320, 5, 12, 0], 0.28, [FAR_GRID, 1]),
  balanced: farProfile([240, 3.5, 10, 0], 0.2, [FAR_GRID, 1]),
  lite: farProfile([140, 2, 8, 0], 0.12, [FAR_GRID, 1]),
};

const horizon = [HORIZON_GRID, GROUND_COVER_RULES.HORIZON_WIDEN] as const;

export const HORIZON_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: farProfile([1200, 1, 8, 0], 0, horizon),
  balanced: farProfile([900, 0.7, 6, 0], 0, horizon),
  lite: farProfile([500, 0.4, 5, 0], 0, horizon),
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

export function shaftForestAt(layout: WorldMapLayout, point: PlanarPoint): number {
  const { floresta } = sampleBiomeWeights(layout, point);
  return floresta > GROUND_COVER_RULES.SHAFT_FOREST_MIN ? floresta : 0;
}
