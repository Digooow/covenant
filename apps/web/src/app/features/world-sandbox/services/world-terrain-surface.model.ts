import {
  type BiomeWeights,
  type PlanarPoint,
  WORLD_BIOMES,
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
import { carpetFlowerShareIndexed, sharpenBiomeWeightsInto } from './world-biome-ecology.model';
import {
  accumulateBareGroundIndexed,
  accumulateBiomeFloorIndexed,
  rockLineFromIndexed,
} from './world-biome-ground.model';
import type { ChunkKey } from './world-hex-chunk.model';
import {
  TERRAIN_BLEND_LAYER_NAMES,
  TERRAIN_SPLAT_ATTRIBUTES,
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
  COLLIDER_SAMPLES: 25,
} as const;

const SPLAT_RULES = {
  SAND_TOP_M: 0.55,
  SAND_FADE_M: 0.45,
  /** Areia só na faixa da costa (`sampleLandness`), não nas baixadas planas terra adentro. */
  SAND_COAST_START: 0.008,
  SAND_COAST_FULL: 0.025,
  /** Serra com mata até ~45°; rocha pura só acima de ~56° ou acima da linha de rocha. */
  ROCK_SLOPE_START: 1,
  ROCK_SLOPE_FULL: 1.5,
  ROCK_HEIGHT_SPAN_M: 160,
  DIRT_PATCH_START: 0.7,
  DIRT_PATCH_FULL: 0.84,
  DIRT_SLOPE_START: 0.75,
  DIRT_SLOPE_FULL: 1,
  PATH_INNER_M: 0.5,
  PATH_OUTER_M: 3.5,
  STONY_SLOPE_START: 0.9,
  STONY_SLOPE_FULL: 1.2,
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
  sharpenBiomeWeightsInto(biomes, SHARPENED_SCRATCH);
  const rockLine = rockLineFromIndexed(SHARPENED_SCRATCH);
  return band(height, rockLine, rockLine + SPLAT_RULES.ROCK_HEIGHT_SPAN_M);
}

const LAYER_COUNT = TERRAIN_BLEND_LAYER_NAMES.length;
const IDX_AREIA = TERRAIN_BLEND_LAYER_NAMES.indexOf('areia');
const IDX_ROCHA = TERRAIN_BLEND_LAYER_NAMES.indexOf('rocha');
const IDX_CAMINHO = TERRAIN_BLEND_LAYER_NAMES.indexOf('caminho');
const IDX_PEDRAS = TERRAIN_BLEND_LAYER_NAMES.indexOf('chao-pedras');
const IDX_TERRA = TERRAIN_BLEND_LAYER_NAMES.indexOf('terra');
const IDX_FLORES = TERRAIN_BLEND_LAYER_NAMES.indexOf('grama-flores');
const PANTANO_INDEX = WORLD_BIOMES.indexOf('pantano');

const SPLAT_ATTR_INDICES: readonly (readonly [number, number, number, number])[] =
  TERRAIN_SPLAT_ATTRIBUTES.map((attribute) => [
    TERRAIN_BLEND_LAYER_NAMES.indexOf(attribute.layers[0]),
    TERRAIN_BLEND_LAYER_NAMES.indexOf(attribute.layers[1]),
    TERRAIN_BLEND_LAYER_NAMES.indexOf(attribute.layers[2]),
    TERRAIN_BLEND_LAYER_NAMES.indexOf(attribute.layers[3]),
  ]);

const SHARPENED_SCRATCH = new Float64Array(WORLD_BIOMES.length);
const FLOOR_SCRATCH = new Float64Array(LAYER_COUNT);
const BARE_SCRATCH = new Float64Array(LAYER_COUNT);
const WEIGHTS_SCRATCH = new Float64Array(LAYER_COUNT);

function claimLayer(layerIdx: number, share: number, free: number): number {
  if (layerIdx < 0 || free <= 0 || share <= 0) return free;
  const taken = Math.min(1, share) * free;
  WEIGHTS_SCRATCH[layerIdx] = (WEIGHTS_SCRATCH[layerIdx] ?? 0) + taken;
  return free - taken;
}

function claimIndexedTable(table: Float64Array, scale: number, free: number): number {
  let rem = free;
  for (let i = 0; i < LAYER_COUNT && rem > 0; i += 1) {
    const share = table[i] ?? 0;
    if (share > 0) rem = claimLayer(i, share * scale, rem);
  }
  return rem;
}

function claimSand(layout: WorldMapLayout, point: PlanarPoint, height: number, free: number) {
  const sandBand =
    1 - band(height, SPLAT_RULES.SAND_TOP_M, SPLAT_RULES.SAND_TOP_M + SPLAT_RULES.SAND_FADE_M);
  const notSwamp = 1 - (SHARPENED_SCRATCH[PANTANO_INDEX] ?? 0);
  if (sandBand <= 0 || notSwamp <= 0 || free <= 0) return free;
  const coast =
    1 -
    band(sampleLandness(layout, point), SPLAT_RULES.SAND_COAST_START, SPLAT_RULES.SAND_COAST_FULL);
  return claimLayer(IDX_AREIA, sandBand * coast * notSwamp, free);
}

function fillSplatWeightsScratch(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  slope: number,
  biomes: BiomeWeights,
  trailWeight?: number,
): void {
  const rules = SPLAT_RULES;
  WEIGHTS_SCRATCH.fill(0);
  sharpenBiomeWeightsInto(biomes, SHARPENED_SCRATCH);
  const rockLine = rockLineFromIndexed(SHARPENED_SCRATCH);
  const patchNoise = surfacePatchNoise(layout, point);
  let free = claimSand(layout, point, height, 1);
  free = claimLayer(
    IDX_ROCHA,
    Math.max(
      band(slope, rules.ROCK_SLOPE_START, rules.ROCK_SLOPE_FULL),
      band(height, rockLine, rockLine + rules.ROCK_HEIGHT_SPAN_M),
    ),
    free,
  );
  if (free > 0)
    free = claimLayer(IDX_CAMINHO, roadWeightAt(layout, point, biomes, trailWeight), free);
  free = claimLayer(IDX_PEDRAS, band(slope, rules.STONY_SLOPE_START, rules.STONY_SLOPE_FULL), free);
  if (free > 0) {
    accumulateBiomeFloorIndexed(SHARPENED_SCRATCH, FLOOR_SCRATCH);
    free = claimIndexedTable(FLOOR_SCRATCH, rules.BIOME_PATCH_FLOOR + patchNoise, free);
  }
  if (free > 0) {
    accumulateBareGroundIndexed(SHARPENED_SCRATCH, BARE_SCRATCH);
    free = claimIndexedTable(BARE_SCRATCH, 1, free);
  }
  free = claimLayer(
    IDX_TERRA,
    Math.max(
      band(patchNoise, rules.DIRT_PATCH_START, rules.DIRT_PATCH_FULL),
      band(slope, rules.DIRT_SLOPE_START, rules.DIRT_SLOPE_FULL),
    ),
    free,
  );
  if (free <= 0) return;
  const flowerAffinity = Math.min(
    1,
    carpetFlowerShareIndexed(SHARPENED_SCRATCH) * rules.FLOWER_PATCH_AFFINITY,
  );
  if (flowerAffinity > 0) {
    claimLayer(
      IDX_FLORES,
      band(flowerPatchNoise(layout, point), rules.FLOWER_PATCH_START, rules.FLOWER_PATCH_FULL) *
        flowerAffinity,
      free,
    );
  }
}

export function writeSplatWeightsAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  slope: number,
  biomes: BiomeWeights,
  splat: readonly Float32Array[],
  vertexIndex: number,
): void {
  fillSplatWeightsScratch(layout, point, height, slope, biomes);
  const base4 = vertexIndex * 4;
  for (let group = 0; group < SPLAT_ATTR_INDICES.length; group += 1) {
    const indices = SPLAT_ATTR_INDICES[group];
    const target = splat[group];
    if (!indices || !target) continue;
    target[base4] = WEIGHTS_SCRATCH[indices[0]] ?? 0;
    target[base4 + 1] = WEIGHTS_SCRATCH[indices[1]] ?? 0;
    target[base4 + 2] = WEIGHTS_SCRATCH[indices[2]] ?? 0;
    target[base4 + 3] = WEIGHTS_SCRATCH[indices[3]] ?? 0;
  }
}

export function splatWeightsAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  gradient: SurfaceGradient,
  biomes?: BiomeWeights,
  trailWeight?: number,
): TerrainSplatWeights {
  fillSplatWeightsScratch(
    layout,
    point,
    height,
    Math.hypot(gradient.dx, gradient.dz),
    biomes ?? sampleBiomeWeights(layout, point),
    trailWeight,
  );
  const weights = {} as Record<TerrainBlendLayer, number>;
  for (let i = 0; i < LAYER_COUNT; i += 1) {
    weights[TERRAIN_BLEND_LAYER_NAMES[i] as TerrainBlendLayer] = WEIGHTS_SCRATCH[i] ?? 0;
  }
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
