import {
  type HardwareTier,
  type PlanarPoint,
  type WorldMapLayout,
  sampleBiomeWeights,
  sampleSurfaceHeight,
} from '@covenant/shared';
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
  FLOWER_BASELINE: 0.04,
  FLOWER_FIELD_SHARE: 0.6,
  LUSH_FLOWER_SHARE: 0.9,
  LUSH_MOSS_SHARE: 0.4,
  LUSH_LEAVES_SHARE: 0.3,
  LUSH_BARE_SHARE: 0.3,
  FOREST_GROVE_SHARE: 0.7,
  FOREST_SWAMP_SHARE: 0.4,
  SHAFT_FOREST_MIN: 0.55,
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
  const rules = GROUND_COVER_RULES;
  const height = sampleSurfaceHeight(layout, point);
  if (height < layout.waterLevelM + rules.SHORE_MARGIN_M) return null;
  const biomes = sampleBiomeWeights(layout, point);
  const weights = splatWeightsAt(layout, point, height, surfaceGradientAt(layout, point), biomes);
  const claimed = Object.values(weights).reduce((sum, value) => sum + value, 0);
  const lush =
    Math.max(0, 1 - claimed) +
    weights['grama-flores'] * rules.LUSH_FLOWER_SHARE +
    weights.musgo * rules.LUSH_MOSS_SHARE +
    weights.folhas * rules.LUSH_LEAVES_SHARE +
    (weights.terra + weights.cascalho + weights['chao-pedras']) * rules.LUSH_BARE_SHARE;
  const forest = Math.min(
    1,
    biomes.floresta +
      biomes.bosque * rules.FOREST_GROVE_SHARE +
      biomes.pantano * rules.FOREST_SWAMP_SHARE,
  );
  const flowers =
    weights['grama-flores'] +
    biomes.campoFlorido * rules.FLOWER_FIELD_SHARE +
    rules.FLOWER_BASELINE;
  return { height, lush, dry: weights['grama-seca'], forest, flowers };
}

export function shaftForestAt(layout: WorldMapLayout, point: PlanarPoint): number {
  const { floresta } = sampleBiomeWeights(layout, point);
  return floresta > GROUND_COVER_RULES.SHAFT_FOREST_MIN ? floresta : 0;
}
