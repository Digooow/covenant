import {
  type BiomeWeights,
  type PlanarPoint,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  sampleTrailWeight,
  surfacePatchNoise,
  worldSpawnSite,
  wrappedPlanarDelta,
} from '@covenant/shared';
import { blendBiomeGround } from './world-biome-ground.model';
import type { ChunkKey } from './world-hex-chunk.model';

export interface TerrainSurface {
  readonly positions: number[];
  readonly normals: number[];
  readonly indices: number[];
  readonly splat: number[];
  readonly tint: number[];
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
  BIOME_PATCH_FLOOR: 0.45,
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
  biomes: BiomeWeights = sampleBiomeWeights(layout, point),
): readonly [dirt: number, rock: number, sand: number, path: number] {
  const rules = SPLAT_RULES;
  const ground = blendBiomeGround(biomes);
  const patchNoise = surfacePatchNoise(layout, point);
  const variation = rules.BIOME_PATCH_FLOOR + patchNoise;
  const shore = 1 - band(height, rules.SAND_TOP_M, rules.SAND_TOP_M + rules.SAND_FADE_M);
  const sand = Math.max(shore, Math.min(1, ground.sand * variation));
  const slope = Math.hypot(gradient.dx, gradient.dz);
  const rock = Math.max(
    band(slope, rules.ROCK_SLOPE_START, rules.ROCK_SLOPE_FULL),
    band(height, rules.ROCK_HEIGHT_START_M, rules.ROCK_HEIGHT_START_M + rules.ROCK_HEIGHT_SPAN_M),
    Math.min(1, ground.rock * variation),
  );
  const patch = band(patchNoise, rules.DIRT_PATCH_START, rules.DIRT_PATCH_FULL);
  const dirt = Math.max(
    patch,
    band(slope, rules.DIRT_SLOPE_START, rules.DIRT_SLOPE_FULL),
    Math.min(1, ground.dirt * variation),
  );
  const path = Math.max(pathWeight(layout, point), sampleTrailWeight(layout, point, biomes));
  const free = 1 - sand;
  const rockShare = rock * free;
  const pathShare = path * (free - rockShare);
  const dirtShare = dirt * (free - rockShare - pathShare);
  return [dirtShare, rockShare, sand, pathShare];
}

export function buildTerrainSurface(layout: WorldMapLayout, key: ChunkKey): TerrainSurface {
  const origin = chunkOrigin(layout, key);
  const { CELLS_X, CELLS_Z } = TERRAIN_GRID;
  const stepX = (layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM)) / CELLS_X;
  const stepZ = (layout.chunkHexes * hexRowSpacing(layout.hexRadiusM)) / CELLS_Z;
  const positions: number[] = [];
  const normals: number[] = [];
  const splat: number[] = [];
  const tint: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= CELLS_Z; row += 1) {
    for (let col = 0; col <= CELLS_X; col += 1) {
      const point = { x: origin.x + col * stepX, z: origin.z + row * stepZ };
      const height = sampleSurfaceHeight(layout, point);
      const gradient = surfaceGradientAt(layout, point);
      const length = Math.hypot(gradient.dx, 1, gradient.dz);
      positions.push(point.x, height, point.z);
      normals.push(-gradient.dx / length, 1 / length, -gradient.dz / length);
      const biomes = sampleBiomeWeights(layout, point);
      splat.push(...splatWeightsAt(layout, point, height, gradient, biomes));
      tint.push(...blendBiomeGround(biomes).tint);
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
  return { positions, normals, indices, splat, tint };
}
