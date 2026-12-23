import {
  type BiomeWeights,
  WORLD_BIOMES,
  type WorldBiome,
  sampleBiomeWeights,
} from './world-biome-field';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { isolineDistance, periodicValueNoise, wrapCell } from './world-periodic-noise';

type ReliefOctave = readonly [cellM: number, share: number, salt: number];
type CutProfile = readonly [cellM: number, salt: number, halfWidthM: number, wallM: number];

export const RELIEF_FIELD = {
  HILLS: {
    AMPLITUDE_M: 5,
    OCTAVES: [
      [150, 0.75, 2_003],
      [60, 0.25, 2_011],
    ],
  },
  MOUNTAINS: {
    AMPLITUDE_M: 26,
    OCTAVES: [
      [260, 0.7, 2_101],
      [95, 0.3, 2_111],
    ],
  },
  TERRACE_STEP_M: 2.4,
  TERRACE_EDGE: 0.18,
  DUNES: { AMPLITUDE_M: 1.6, WAVES_X: 170, WAVES_Z: 55, WARP_CELL_M: 90, WARP_SALT: 2_201 },
  CANYON: { PROFILE: [560, 2_301, 6, 7], DEPTH_M: 10 },
  RAVINE: { PROFILE: [240, 2_401, 1.4, 2.2], DEPTH_M: 3 },
  VOLCANO: {
    CELL_M: 420,
    SALT: 2_501,
    RADIUS_M: 120,
    HEIGHT_M: 30,
    CRATER_M: 22,
    CRATER_DEPTH_M: 9,
  },
  SWAMP: { BASE_M: 0.3, POOL_CELL_M: 26, POOL_SALT: 2_601, POOL_START: 0.5, POOL_DEPTH_M: 0.6 },
  ISOLINE_PROBE_M: 1,
  MEDIAN_LEVEL: 0.5,
} as const;

export const RELIEF_FEATURES = [
  'hills',
  'mountains',
  'terraces',
  'dunes',
  'canyon',
  'ravine',
  'volcano',
  'swamp',
] as const;
export type ReliefFeature = (typeof RELIEF_FEATURES)[number];
type FeatureShares = readonly [number, number, number, number, number, number, number, number];

export const BIOME_RELIEF: Readonly<Record<WorldBiome, FeatureShares>> = {
  campo: [0.5, 0, 0, 0, 0, 0.4, 0, 0],
  campoFlorido: [0.6, 0, 0, 0, 0, 0, 0, 0],
  floresta: [1, 0.15, 0, 0, 0, 0.2, 0, 0],
  bosque: [0.9, 0.1, 0, 0, 0, 0.3, 0, 0],
  planicie: [0.2, 0, 0, 0, 0.2, 0.8, 0, 0],
  capimAlto: [0.4, 0, 0, 0, 0, 0.8, 0, 0],
  pantano: [0, 0, 0, 0, 0, 0, 0, 1],
  pedreira: [0.6, 1, 1, 0, 0.6, 0.3, 0, 0],
  deserto: [0.3, 0.2, 0, 1, 1, 0.3, 0, 0],
  vulcanico: [0.4, 0.7, 0, 0, 0.3, 1, 1, 0],
};

function featureShare(weights: BiomeWeights, column: number): number {
  let sum = 0;
  for (const biome of WORLD_BIOMES) {
    const w = weights[biome];
    if (w <= 0) continue;
    sum += w * (BIOME_RELIEF[biome][column] ?? 0);
  }
  return sum;
}

const TAU = Math.PI * 2;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function octaveSum(
  layout: WorldMapLayout,
  point: PlanarPoint,
  octaves: readonly ReliefOctave[],
  shape: (value: number) => number,
): number {
  return octaves.reduce(
    (sum, [cellM, share, salt]) =>
      sum + shape(periodicValueNoise(layout, point, cellM, salt)) * share,
    0,
  );
}

function ridge(value: number): number {
  const crest = 1 - Math.abs(value * 2 - 1);
  return crest * crest;
}

function terrace(height: number): number {
  const { TERRACE_STEP_M, TERRACE_EDGE } = RELIEF_FIELD;
  const level = Math.floor(height / TERRACE_STEP_M);
  const within = height / TERRACE_STEP_M - level;
  return (level + smoothstep(1 - TERRACE_EDGE, 1, within)) * TERRACE_STEP_M;
}

function dunes(layout: WorldMapLayout, point: PlanarPoint): number {
  const { AMPLITUDE_M, WAVES_X, WAVES_Z, WARP_CELL_M, WARP_SALT } = RELIEF_FIELD.DUNES;
  const period = worldPeriod(layout);
  const warp = periodicValueNoise(layout, point, WARP_CELL_M, WARP_SALT) * TAU;
  const phase = TAU * (WAVES_X * (point.x / period.x) + WAVES_Z * (point.z / period.z)) + warp;
  return (0.5 + 0.5 * Math.sin(phase)) ** 2 * AMPLITUDE_M;
}

function cutDepth(
  layout: WorldMapLayout,
  point: PlanarPoint,
  [cellM, salt, halfWidthM, wallM]: CutProfile,
): number {
  const distance = isolineDistance(
    (probe) => periodicValueNoise(layout, probe, cellM, salt) - RELIEF_FIELD.MEDIAN_LEVEL,
    point,
    RELIEF_FIELD.ISOLINE_PROBE_M,
  );
  return 1 - smoothstep(halfWidthM, halfWidthM + wallM, distance);
}

interface VolcanoGrid {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly sizeX: number;
  readonly sizeZ: number;
  /** Deslocamento sorteado do centro de cada célula (x, z), NaN até a primeira leitura. */
  readonly offsets: Float64Array;
}

const VOLCANO_GRIDS = new WeakMap<WorldMapLayout, VolcanoGrid>();

function volcanoGrid(layout: WorldMapLayout): VolcanoGrid {
  const cached = VOLCANO_GRIDS.get(layout);
  if (cached) return cached;
  const { CELL_M } = RELIEF_FIELD.VOLCANO;
  const period = worldPeriod(layout);
  const cellsX = Math.max(1, Math.round(period.x / CELL_M));
  const cellsZ = Math.max(1, Math.round(period.z / CELL_M));
  const grid: VolcanoGrid = {
    cellsX,
    cellsZ,
    sizeX: period.x / cellsX,
    sizeZ: period.z / cellsZ,
    offsets: new Float64Array(cellsX * cellsZ * 2).fill(Number.NaN),
  };
  VOLCANO_GRIDS.set(layout, grid);
  return grid;
}

/** O sorteio de cada célula é fixo: guardado na primeira vez, igual a recalcular. */
function volcanoOffsets(layout: WorldMapLayout, grid: VolcanoGrid, i: number, j: number) {
  const { SALT } = RELIEF_FIELD.VOLCANO;
  const wi = wrapCell(i, grid.cellsX);
  const wj = wrapCell(j, grid.cellsZ);
  const slot = (wj * grid.cellsX + wi) * 2;
  if (Number.isNaN(grid.offsets[slot])) {
    const jitter = { x: wi * grid.sizeX, z: wj * grid.sizeZ };
    grid.offsets[slot] = periodicValueNoise(layout, jitter, grid.sizeX, SALT);
    grid.offsets[slot + 1] = periodicValueNoise(layout, jitter, grid.sizeX, SALT + 1);
  }
  return slot;
}

function volcanoLift(layout: WorldMapLayout, point: PlanarPoint): number {
  const { RADIUS_M, HEIGHT_M, CRATER_M, CRATER_DEPTH_M } = RELIEF_FIELD.VOLCANO;
  const grid = volcanoGrid(layout);
  const { sizeX, sizeZ, offsets } = grid;
  const baseI = Math.floor(point.x / sizeX);
  const baseJ = Math.floor(point.z / sizeZ);
  let lift = 0;
  for (let di = -1; di <= 1; di += 1) {
    for (let dj = -1; dj <= 1; dj += 1) {
      const i = baseI + di;
      const j = baseJ + dj;
      const slot = volcanoOffsets(layout, grid, i, j);
      const cx = (i + 0.2 + 0.6 * (offsets[slot] ?? 0)) * sizeX;
      const cz = (j + 0.2 + 0.6 * (offsets[slot + 1] ?? 0)) * sizeZ;
      const distance = Math.hypot(point.x - cx, point.z - cz);
      const cone = clamp01(1 - distance / RADIUS_M) ** 1.6 * HEIGHT_M;
      const crater = (1 - smoothstep(CRATER_M * 0.4, CRATER_M, distance)) * CRATER_DEPTH_M;
      lift = Math.max(lift, cone - crater);
    }
  }
  return lift;
}

function swampHeight(layout: WorldMapLayout, point: PlanarPoint): number {
  const { BASE_M, POOL_CELL_M, POOL_SALT, POOL_START, POOL_DEPTH_M } = RELIEF_FIELD.SWAMP;
  const pool = smoothstep(
    POOL_START,
    POOL_START + 0.12,
    periodicValueNoise(layout, point, POOL_CELL_M, POOL_SALT),
  );
  return BASE_M - pool * POOL_DEPTH_M;
}

function whenShared(share: number, compute: () => number): number {
  return share > 0 ? share * compute() : 0;
}

export function applyBiomeRelief(
  layout: WorldMapLayout,
  point: PlanarPoint,
  height: number,
  weights: BiomeWeights = sampleBiomeWeights(layout, point),
): number {
  const { HILLS, MOUNTAINS, CANYON, RAVINE } = RELIEF_FIELD;
  const hills = whenShared(
    featureShare(weights, 0),
    () => octaveSum(layout, point, HILLS.OCTAVES, (value) => value) * HILLS.AMPLITUDE_M,
  );
  const rawMountain = whenShared(
    featureShare(weights, 1),
    () => octaveSum(layout, point, MOUNTAINS.OCTAVES, ridge) * MOUNTAINS.AMPLITUDE_M,
  );
  const terraceShare = featureShare(weights, 2);
  const mountain =
    terraceShare > 0
      ? rawMountain + (terrace(rawMountain) - rawMountain) * terraceShare
      : rawMountain;
  const lifted =
    height +
    hills +
    mountain +
    whenShared(featureShare(weights, 3), () => dunes(layout, point)) +
    whenShared(featureShare(weights, 6), () => volcanoLift(layout, point));
  const carved =
    lifted -
    whenShared(
      featureShare(weights, 4),
      () => cutDepth(layout, point, CANYON.PROFILE) * CANYON.DEPTH_M,
    ) -
    whenShared(
      featureShare(weights, 5),
      () => cutDepth(layout, point, RAVINE.PROFILE) * RAVINE.DEPTH_M,
    );
  const swamp = featureShare(weights, 7);
  return swamp > 0 ? carved + (swampHeight(layout, point) - carved) * swamp : carved;
}
