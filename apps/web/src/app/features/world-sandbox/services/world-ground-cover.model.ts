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
  CROSSFADE_M: 28,
  FLOWERS_PER_M2: 2.8,
  SHAFT_FOREST_MIN: 0.45,
} as const;

/**
 * Grama perto do herói: a mesma densidade em todos os níveis (pedido do Rodrigo, 2026-12-25:
 * "priorize deixar leve aproximando a tela ao invez de piorar a qualidade grafica"). O Lite e o
 * Equilibrado cortam só o raio, junto com a câmera mais perto (`WORLD_FOLLOW_MAX_RADIUS_BY_TIER`).
 */
const NEAR_LOOK = { clumpsPerM2: 8, blades: 6, lowPerM2: 4, shaftChance: 0.72, weedsPerM2: 1.2 };
const CLOSE_LOOK = { clumpsPerM2: 14, blades: 5, lowPerM2: 5 };

const nearRingOf = (radiusM: number): GrassProfile =>
  nearProfile([radiusM, NEAR_LOOK.clumpsPerM2, NEAR_LOOK.blades, NEAR_LOOK.lowPerM2], 0, 0, [
    NEAR_LOOK.shaftChance,
    NEAR_LOOK.weedsPerM2,
  ]);

const closeRingOf = (radiusM: number): GrassProfile =>
  nearProfile(
    [radiusM, CLOSE_LOOK.clumpsPerM2, CLOSE_LOOK.blades, CLOSE_LOOK.lowPerM2],
    0,
    0,
    [0, 0],
  );

export const GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: nearRingOf(44),
  balanced: nearRingOf(34),
  lite: nearRingOf(24),
};

/** A grama fina e densa de perto do herói vai até `radiusM - 6` m do herói, voando ou não. */
export const CLOSE_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: closeRingOf(20),
  balanced: closeRingOf(16),
  lite: closeRingOf(12),
};

/**
 * Grama e flores de longe: alcance equilibrado até ~190 m (além disso o carpete procedural
 * `TERRAIN_CARPET` assume sem costura, reduzindo milhões de triângulos subpixel e calor da GPU).
 */
const FAR_REACH = { radiusM: 115, flowerShare: 0.28, horizonRadiusM: 190 } as const;

export const FAR_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: farProfile([FAR_REACH.radiusM, 1.8, 5, 0], FAR_REACH.flowerShare, [FAR_GRID, 1]),
  balanced: farProfile([FAR_REACH.radiusM, 1.5, 5, 0], FAR_REACH.flowerShare, [FAR_GRID, 1]),
  lite: farProfile([FAR_REACH.radiusM, 1.1, 4, 0], FAR_REACH.flowerShare, [FAR_GRID, 1]),
};

const horizon = [HORIZON_GRID, GROUND_COVER_RULES.HORIZON_WIDEN] as const;

export const HORIZON_GRASS_PROFILES: Readonly<Record<HardwareTier, GrassProfile>> = {
  ultra: farProfile([FAR_REACH.horizonRadiusM, 0.6, 4, 0], 0, horizon),
  balanced: farProfile([FAR_REACH.horizonRadiusM, 0.5, 4, 0], 0, horizon),
  lite: farProfile([FAR_REACH.horizonRadiusM, 0.35, 4, 0], 0, horizon),
};

export interface GroundCover {
  readonly height: number;
  readonly lush: number;
  readonly dry: number;
  readonly forest: number;
  readonly flowers: number;
  readonly bare: number;
  readonly soil: number;
  /** Peso de `grama-seca` do chão aqui: a cor que a grama toma de longe. */
  readonly golden: number;
}

/** Quanto da grama daqui é capim seco (0 verde, 1 seco), para a cor e a altura da lâmina de perto. */
export function dryShareOf({ lush, dry }: Pick<GroundCover, 'lush' | 'dry'>): number {
  return Math.min(1, dry / Math.max(0.01, lush + dry));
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
    golden: weights['grama-seca'],
  };
}

export function shaftForestAt(layout: WorldMapLayout, point: PlanarPoint): number {
  const { floresta } = sampleBiomeWeights(layout, point);
  return floresta > GROUND_COVER_RULES.SHAFT_FOREST_MIN ? floresta : 0;
}
