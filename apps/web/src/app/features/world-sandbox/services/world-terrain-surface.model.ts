import {
  type BiomeWeights,
  type PlanarPoint,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  periodicValueNoise,
  sampleBiomeWeights,
  sampleLandness,
  sampleSurfaceHeight,
  sampleTrailWeight,
  surfacePatchNoise,
  worldSpawnSite,
  wrappedPlanarDelta,
} from '@covenant/shared';
import { blendCarpet, sharpenBiomeWeights } from './world-biome-ecology.model';
import { blendBareGround, blendBiomeFloor, rockLineAt } from './world-biome-ground.model';
import type { ChunkKey } from './world-hex-chunk.model';
import {
  EMPTY_SPLAT_WEIGHTS,
  type TerrainBlendLayer,
  type TerrainSplatWeights,
} from './world-terrain-layers';

export interface TerrainSurfaceBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface TerrainSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly splat: readonly Float32Array[];
  readonly bounds?: TerrainSurfaceBounds;
}

export interface ChunkHeightField {
  readonly originX: number;
  readonly originZ: number;
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly samples: number;
  readonly heights: Float32Array;
}

export interface SurfaceGradient {
  readonly dx: number;
  readonly dz: number;
}

export const TERRAIN_GRID = {
  CELLS_X: 44,
  CELLS_Z: 44,
  SLOPE_PROBE_M: 1.2,
  COLLIDER_SAMPLES: 45,
} as const;

const SPLAT_RULES = {
  SAND_TOP_M: 0.55,
  SAND_FADE_M: 0.45,
  /** Areia só na faixa da costa (`sampleLandness`), não nas baixadas planas terra adentro. */
  SAND_COAST_START: 0.008,
  SAND_COAST_FULL: 0.025,
  /** Serra com mata até ~35°; rocha pura só acima de ~48° ou acima da linha de rocha. */
  ROCK_SLOPE_START: 0.7,
  ROCK_SLOPE_FULL: 1.1,
  ROCK_HEIGHT_SPAN_M: 160,
  DIRT_PATCH_START: 0.7,
  DIRT_PATCH_FULL: 0.84,
  DIRT_SLOPE_START: 0.45,
  DIRT_SLOPE_FULL: 0.65,
  PATH_INNER_M: 0.5,
  PATH_OUTER_M: 3.5,
  STONY_SLOPE_START: 0.55,
  STONY_SLOPE_FULL: 0.75,
  FLOWER_PATCH_START: 0.66,
  FLOWER_PATCH_FULL: 0.8,
  FLOWER_PATCH_CELL_M: 17,
  FLOWER_PATCH_SALT: 509,
  BIOME_PATCH_FLOOR: 0.55,
  FLOWER_PATCH_AFFINITY: 3,
} as const;

function band(value: number, start: number, full: number): number {
  const t = Math.min(1, Math.max(0, (value - start) / (full - start)));
  return t * t * (3 - 2 * t);
}

export function chunkOrigin(layout: WorldMapLayout, key: ChunkKey): PlanarPoint {
  return {
    x: key.cx * layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM),
    z: key.cz * layout.chunkHexes * hexRowSpacing(layout.hexRadiusM),
  };
}

export function surfaceGradientAt(layout: WorldMapLayout, point: PlanarPoint): SurfaceGradient {
  const probe = TERRAIN_GRID.SLOPE_PROBE_M;
  const east = sampleSurfaceHeight(layout, { x: point.x + probe, z: point.z });
  const west = sampleSurfaceHeight(layout, { x: point.x - probe, z: point.z });
  const north = sampleSurfaceHeight(layout, { x: point.x, z: point.z + probe });
  const south = sampleSurfaceHeight(layout, { x: point.x, z: point.z - probe });
  return { dx: (east - west) / (2 * probe), dz: (north - south) / (2 * probe) };
}

function flowerPatchNoise(layout: WorldMapLayout, point: PlanarPoint): number {
  return periodicValueNoise(
    layout,
    point,
    SPLAT_RULES.FLOWER_PATCH_CELL_M,
    SPLAT_RULES.FLOWER_PATCH_SALT,
  );
}

function pathWeight(layout: WorldMapLayout, point: PlanarPoint): number {
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  const beyondPlaza = Math.hypot(delta.x, delta.z) - layout.plazaRadiusM;
  return 1 - band(beyondPlaza, SPLAT_RULES.PATH_INNER_M, SPLAT_RULES.PATH_OUTER_M);
}

export function roadWeightAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biomes: BiomeWeights = sampleBiomeWeights(layout, point),
  trailWeight: number = sampleTrailWeight(layout, point, biomes),
): number {
  return Math.max(pathWeight(layout, point), trailWeight);
}

/**
 * Parte de rocha que a altura sozinha já garante no ponto. Areia, trilha e
 * inclinação só podem somar mais chão nu, então isto é um piso de `splatWeightsAt`.
 */
export function bareFloorFromHeight(height: number, biomes: BiomeWeights): number {
  const rockLine = rockLineAt(sharpenBiomeWeights(biomes));
  return band(height, rockLine, rockLine + SPLAT_RULES.ROCK_HEIGHT_SPAN_M);
}

export function splatWeightsAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  gradient: SurfaceGradient,
  biomes: BiomeWeights = sampleBiomeWeights(layout, point),
  trailWeight?: number,
): TerrainSplatWeights {
  const rules = SPLAT_RULES;
  const slope = Math.hypot(gradient.dx, gradient.dz);
  const ecology = sharpenBiomeWeights(biomes);
  const rockLine = rockLineAt(ecology);
  const patchNoise = surfacePatchNoise(layout, point);
  const variation = rules.BIOME_PATCH_FLOOR + patchNoise;
  const weights: Record<TerrainBlendLayer, number> = { ...EMPTY_SPLAT_WEIGHTS };
  let free = 1;
  const claim = (layer: TerrainBlendLayer, share: number) => {
    const taken = Math.min(1, Math.max(0, share)) * free;
    weights[layer] += taken;
    free -= taken;
  };
  const coast =
    1 - band(sampleLandness(layout, point), rules.SAND_COAST_START, rules.SAND_COAST_FULL);
  const shore = (1 - band(height, rules.SAND_TOP_M, rules.SAND_TOP_M + rules.SAND_FADE_M)) * coast;
  claim('areia', shore * (1 - ecology.pantano));
  claim(
    'rocha',
    Math.max(
      band(slope, rules.ROCK_SLOPE_START, rules.ROCK_SLOPE_FULL),
      band(height, rockLine, rockLine + rules.ROCK_HEIGHT_SPAN_M),
    ),
  );
  claim('caminho', roadWeightAt(layout, point, biomes, trailWeight));
  claim('chao-pedras', band(slope, rules.STONY_SLOPE_START, rules.STONY_SLOPE_FULL));
  for (const [layer, share] of blendBiomeFloor(ecology)) claim(layer, share * variation);
  for (const [layer, share] of blendBareGround(ecology)) claim(layer, share);
  claim(
    'terra',
    Math.max(
      band(patchNoise, rules.DIRT_PATCH_START, rules.DIRT_PATCH_FULL),
      band(slope, rules.DIRT_SLOPE_START, rules.DIRT_SLOPE_FULL),
    ),
  );
  const flowerAffinity = Math.min(1, blendCarpet(ecology)[2] * rules.FLOWER_PATCH_AFFINITY);
  claim(
    'grama-flores',
    band(flowerPatchNoise(layout, point), rules.FLOWER_PATCH_START, rules.FLOWER_PATCH_FULL) *
      flowerAffinity,
  );
  return weights;
}

export interface SampledTerrainGridSpec {
  readonly originX: number;
  readonly originZ: number;
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly stepX: number;
  readonly stepZ: number;
}
