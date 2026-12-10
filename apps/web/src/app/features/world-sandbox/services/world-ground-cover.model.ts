import {
  type HardwareTier,
  type PlanarPoint,
  type WorldMapLayout,
  sampleBiomeWeights,
  sampleSurfaceHeight,
} from '@covenant/shared';
import { blendCarpet, carpetSoil, sharpenBiomeWeights } from './world-biome-ecology.model';
import { splatWeightsAt, surfaceGradientAt } from './world-terrain-surface.model';

export interface GrassProfile {
  readonly radiusM: number;
  readonly clumpsPerM2: number;
  readonly blades: number;
  readonly flowersPerM2: number;
  readonly undergrowthPerM2: number;
  readonly shaftChance: number;
}

const grassProfile = (
  radiusM: number,
  clumpsPerM2: number,
  blades: number,
  undergrowthPerM2: number,
  shaftChance: number,
): GrassProfile => ({
  radiusM,
  clumpsPerM2,
  blades,
  flowersPerM2: GROUND_COVER_RULES.FLOWERS_PER_M2,
  undergrowthPerM2,
  shaftChance,
});

export const GROUND_COVER_RULES = {
  TILE_M: 8,
  SAMPLE_M: 2,
  SHORE_MARGIN_M: 0.2,
  FLOWERS_PER_M2: 0.75,
  SHAFT_FOREST_MIN: 0.8,
} as const;

export const GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: grassProfile(48, 14, 14, 0.9, 0.6),
  balanced: grassProfile(34, 10, 11, 0.6, 0.35),
  lite: grassProfile(20, 7, 8, 0.35, 0),
};

export interface GroundCover {
  readonly height: number;
  readonly lush: number;
  readonly dry: number;
  readonly forest: number;
  readonly flowers: number;
}

export function coverNoise(x: number, z: number, salt: number): number {
  const value = Math.sin(x * 157.31 + z * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

export function groundCoverAt(layout: WorldMapLayout, point: PlanarPoint): GroundCover | null {
  const height = sampleSurfaceHeight(layout, point);
  if (height < layout.waterLevelM + GROUND_COVER_RULES.SHORE_MARGIN_M) return null;
  const biomes = sampleBiomeWeights(layout, point);
  const weights = splatWeightsAt(layout, point, height, surfaceGradientAt(layout, point), biomes);
  const [grass, dryness, flowers, ferns] = blendCarpet(sharpenBiomeWeights(biomes));
  const soil = carpetSoil(weights);
  const carpet = grass * soil;
  return {
    height,
    lush: carpet * (1 - dryness),
    dry: carpet * dryness,
    forest: ferns * soil,
    flowers: flowers * soil,
  };
}

export function shaftForestAt(layout: WorldMapLayout, point: PlanarPoint): number {
  const { floresta } = sampleBiomeWeights(layout, point);
  return floresta > GROUND_COVER_RULES.SHAFT_FOREST_MIN ? floresta : 0;
}
