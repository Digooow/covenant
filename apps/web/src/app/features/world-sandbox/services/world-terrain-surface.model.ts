import {
  type PlanarPoint,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  periodicValueNoise,
  sampleSurfaceHeight,
  surfacePatchNoise,
  worldSpawnSite,
  wrappedPlanarDelta,
} from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import {
  EMPTY_SPLAT_WEIGHTS,
  TERRAIN_SPLAT_ATTRIBUTES,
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
  ROCK_HEIGHT_START_M: 9,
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

export function splatWeightsAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  gradient: SurfaceGradient,
): TerrainSplatWeights {
  const rules = SPLAT_RULES;
  const sand = 1 - band(height, rules.SAND_TOP_M, rules.SAND_TOP_M + rules.SAND_FADE_M);
  const slope = Math.hypot(gradient.dx, gradient.dz);
  const rock = Math.max(
    band(slope, rules.ROCK_SLOPE_START, rules.ROCK_SLOPE_FULL),
    band(height, rules.ROCK_HEIGHT_START_M, rules.ROCK_HEIGHT_START_M + rules.ROCK_HEIGHT_SPAN_M),
  );
  const patch = band(
    surfacePatchNoise(layout, point),
    rules.DIRT_PATCH_START,
    rules.DIRT_PATCH_FULL,
  );
  const dirt = Math.max(patch, band(slope, rules.DIRT_SLOPE_START, rules.DIRT_SLOPE_FULL));
  const path = pathWeight(layout, point);
  const free = 1 - sand;
  const rockShare = rock * free;
  const pathShare = path * (free - rockShare);
  const dirtShare = dirt * (free - rockShare - pathShare);
  const flowers = band(
    flowerPatchNoise(layout, point),
    rules.FLOWER_PATCH_START,
    rules.FLOWER_PATCH_FULL,
  );
  const grassLeft = free - rockShare - pathShare - dirtShare;
  const stony = band(slope, rules.STONY_SLOPE_START, rules.STONY_SLOPE_FULL) * dirtShare;
  return {
    ...EMPTY_SPLAT_WEIGHTS,
    terra: dirtShare - stony,
    rocha: rockShare,
    areia: sand,
    caminho: pathShare,
    'chao-pedras': stony,
    'grama-flores': flowers * grassLeft,
  };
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
