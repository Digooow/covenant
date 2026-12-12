import {
  type BiomeWeights,
  type PlanarPoint,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  periodicValueNoise,
  sampleBiomeWeights,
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
  TERRAIN_SPLAT_ATTRIBUTES,
  type TerrainBlendLayer,
  type TerrainSplatWeights,
} from './world-terrain-layers';

export interface TerrainSurface {
  readonly positions: number[];
  readonly normals: number[];
  readonly indices: number[];
  readonly splat: readonly number[][];
}

interface SurfaceGradient {
  readonly dx: number;
  readonly dz: number;
}

export const TERRAIN_GRID = { CELLS_X: 44, CELLS_Z: 38, SLOPE_PROBE_M: 1.2 } as const;

const SPLAT_RULES = {
  SAND_TOP_M: 0.55,
  SAND_FADE_M: 0.45,
  ROCK_SLOPE_START: 0.5,
  ROCK_SLOPE_FULL: 0.85,
  ROCK_HEIGHT_SPAN_M: 4,
  DIRT_PATCH_START: 0.7,
  DIRT_PATCH_FULL: 0.84,
  DIRT_SLOPE_START: 0.3,
  DIRT_SLOPE_FULL: 0.48,
  PATH_INNER_M: 0.5,
  PATH_OUTER_M: 3.5,
  STONY_SLOPE_START: 0.36,
  STONY_SLOPE_FULL: 0.5,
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
): number {
  return Math.max(pathWeight(layout, point), sampleTrailWeight(layout, point, biomes));
}

export function splatWeightsAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  gradient: SurfaceGradient,
  biomes: BiomeWeights = sampleBiomeWeights(layout, point),
): TerrainSplatWeights {
  const rules = SPLAT_RULES;
  const slope = Math.hypot(gradient.dx, gradient.dz);
  const ecology = sharpenBiomeWeights(biomes);
  const rockLine = rockLineAt(ecology);
  const variation = rules.BIOME_PATCH_FLOOR + surfacePatchNoise(layout, point);
  const weights: Record<TerrainBlendLayer, number> = { ...EMPTY_SPLAT_WEIGHTS };
  let free = 1;
  const claim = (layer: TerrainBlendLayer, share: number) => {
    const taken = Math.min(1, Math.max(0, share)) * free;
    weights[layer] += taken;
    free -= taken;
  };
  const shore = 1 - band(height, rules.SAND_TOP_M, rules.SAND_TOP_M + rules.SAND_FADE_M);
  claim('areia', shore * (1 - ecology.pantano));
  claim(
    'rocha',
    Math.max(
      band(slope, rules.ROCK_SLOPE_START, rules.ROCK_SLOPE_FULL),
      band(height, rockLine, rockLine + rules.ROCK_HEIGHT_SPAN_M),
    ),
  );
  claim('caminho', roadWeightAt(layout, point, biomes));
  claim('chao-pedras', band(slope, rules.STONY_SLOPE_START, rules.STONY_SLOPE_FULL));
  for (const [layer, share] of blendBiomeFloor(ecology)) claim(layer, share * variation);
  for (const [layer, share] of blendBareGround(ecology)) claim(layer, share);
  claim(
    'terra',
    Math.max(
      band(surfacePatchNoise(layout, point), rules.DIRT_PATCH_START, rules.DIRT_PATCH_FULL),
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

export function buildTerrainSurface(layout: WorldMapLayout, key: ChunkKey): TerrainSurface {
  const origin = chunkOrigin(layout, key);
  const { CELLS_X, CELLS_Z } = TERRAIN_GRID;
  const stepX = (layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM)) / CELLS_X;
  const stepZ = (layout.chunkHexes * hexRowSpacing(layout.hexRadiusM)) / CELLS_Z;
  const positions: number[] = [];
  const normals: number[] = [];
  const splat = TERRAIN_SPLAT_ATTRIBUTES.map((): number[] => []);
  const indices: number[] = [];
  for (let row = 0; row <= CELLS_Z; row += 1) {
    for (let col = 0; col <= CELLS_X; col += 1) {
      const point = { x: origin.x + col * stepX, z: origin.z + row * stepZ };
      const height = sampleSurfaceHeight(layout, point);
      const gradient = surfaceGradientAt(layout, point);
      const length = Math.hypot(gradient.dx, 1, gradient.dz);
      positions.push(point.x, height, point.z);
      normals.push(-gradient.dx / length, 1 / length, -gradient.dz / length);
      const weights = splatWeightsAt(layout, point, height, gradient);
      TERRAIN_SPLAT_ATTRIBUTES.forEach((attribute, group) => {
        splat[group]?.push(...attribute.layers.map((layer) => weights[layer]));
      });
    }
  }
  const span = CELLS_X + 1;
  for (let row = 0; row < CELLS_Z; row += 1) {
    for (let col = 0; col < CELLS_X; col += 1) {
      const lower = row * span + col;
      const upper = lower + span;
      indices.push(lower, lower + 1, upper, lower + 1, upper + 1, upper);
    }
  }
  return { positions, normals, indices, splat };
}
