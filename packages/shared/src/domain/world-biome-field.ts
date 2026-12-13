import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';
import { isolineDistance, periodicValueNoise } from './world-periodic-noise';

export const WORLD_BIOMES = [
  'campo',
  'campoFlorido',
  'floresta',
  'bosque',
  'planicie',
  'capimAlto',
  'pantano',
  'pedreira',
  'deserto',
  'vulcanico',
] as const;
export type WorldBiome = (typeof WORLD_BIOMES)[number];
export type BiomeWeights = Readonly<Record<WorldBiome, number>>;

type Climate = readonly [moisture: number, ruggedness: number, heat: number];
type ClimateNiche = readonly [moisture: number, ruggedness: number, heat: number, reach: number];

export const BIOME_CLIMATE: Readonly<Record<WorldBiome, ClimateNiche>> = {
  campo: [0.5, 0.4, 0.5, 0.05],
  campoFlorido: [0.62, 0.3, 0.62, 0.01],
  floresta: [0.92, 0.5, 0.4, 0.025],
  bosque: [0.72, 0.5, 0.55, 0],
  planicie: [0.3, 0.22, 0.45, 0],
  capimAlto: [0.42, 0.12, 0.72, 0],
  pantano: [0.98, 0.1, 0.5, -0.02],
  pedreira: [0.4, 0.95, 0.4, -0.02],
  deserto: [0.06, 0.5, 0.85, -0.012],
  vulcanico: [0.15, 0.95, 1, -0.04],
};

export const BIOME_FIELD = {
  LAYERS: [
    { CELL_M: 900, DETAIL_CELL_M: 300, SALT: 701, DETAIL_SALT: 709 },
    { CELL_M: 1_050, DETAIL_CELL_M: 330, SALT: 811, DETAIL_SALT: 821 },
    { CELL_M: 980, DETAIL_CELL_M: 310, SALT: 1_301, DETAIL_SALT: 1_309 },
  ],
  WARP: { CELL_M: 380, AMPLITUDE_M: 110, SALT_X: 907, SALT_Z: 919 },
  DETAIL_SHARE: 0.25,
  CONTRAST: 2.2,
  SHARPNESS: 55,
  SPAWN_CALM_INNER_M: 80,
  SPAWN_CALM_OUTER_M: 210,
  SPAWN_CALM_WOBBLE_M: 55,
} as const;

export const TRAIL_FIELD = {
  NETWORKS: [
    [230, 74, 1_103],
    [300, 90, 1_217],
  ],
  DETAIL_SHARE: 0.22,
  LATTICE_SHIFT: [0.37, 0.61],
  MEDIAN_LEVEL: 0.5,
  SPAWN_PULL_INNER_M: 120,
  SPAWN_PULL_OUTER_M: 420,
  GRADIENT_PROBE_M: 1,
  HALF_WIDTH_M: 1.1,
  FADE_M: 1.2,
  MIN_LAND_HEIGHT_M: 0.45,
  LAND_FADE_M: 0.35,
  AFFINITY_START: 0.3,
  AFFINITY_FULL: 0.6,
} as const;

export const BIOME_TRAIL_AFFINITY: BiomeWeights = {
  campo: 1,
  campoFlorido: 0.9,
  floresta: 0.6,
  bosque: 0.85,
  planicie: 1,
  capimAlto: 0.85,
  pantano: 0.5,
  pedreira: 0.5,
  deserto: 0.45,
  vulcanico: 0.1,
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function warpedPoint(layout: WorldMapLayout, point: PlanarPoint): PlanarPoint {
  const { CELL_M, AMPLITUDE_M, SALT_X, SALT_Z } = BIOME_FIELD.WARP;
  return {
    x: point.x + (periodicValueNoise(layout, point, CELL_M, SALT_X) - 0.5) * 2 * AMPLITUDE_M,
    z: point.z + (periodicValueNoise(layout, point, CELL_M, SALT_Z) - 0.5) * 2 * AMPLITUDE_M,
  };
}

function climateValue(
  layout: WorldMapLayout,
  point: PlanarPoint,
  layer: (typeof BIOME_FIELD.LAYERS)[number],
): number {
  const share = BIOME_FIELD.DETAIL_SHARE;
  const broad = periodicValueNoise(layout, point, layer.CELL_M, layer.SALT);
  const detail = periodicValueNoise(layout, point, layer.DETAIL_CELL_M, layer.DETAIL_SALT);
  const mixed = broad * (1 - share) + detail * share;
  return clamp01(0.5 + (mixed - 0.5) * BIOME_FIELD.CONTRAST);
}

export function sampleClimate(layout: WorldMapLayout, point: PlanarPoint): Climate {
  const warped = warpedPoint(layout, point);
  const layers = BIOME_FIELD.LAYERS;
  return [
    climateValue(layout, warped, layers[0]),
    climateValue(layout, warped, layers[1]),
    climateValue(layout, warped, layers[2]),
  ];
}

function spawnCalm(layout: WorldMapLayout, point: PlanarPoint): number {
  const { SPAWN_CALM_INNER_M, SPAWN_CALM_OUTER_M, SPAWN_CALM_WOBBLE_M, WARP } = BIOME_FIELD;
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  const wobble = (periodicValueNoise(layout, point, WARP.CELL_M / 2, WARP.SALT_X) - 0.5) * 2;
  const distance = Math.hypot(delta.x, delta.z) + wobble * SPAWN_CALM_WOBBLE_M;
  return 1 - smoothstep(SPAWN_CALM_INNER_M, SPAWN_CALM_OUTER_M, distance);
}

export function sampleBiomeWeights(layout: WorldMapLayout, point: PlanarPoint): BiomeWeights {
  const [moisture, ruggedness, heat] = sampleClimate(layout, point);
  const sharpness = BIOME_FIELD.SHARPNESS;
  const raw = new Float64Array(WORLD_BIOMES.length);
  let total = 0;
  for (let i = 0; i < WORLD_BIOMES.length; i += 1) {
    const biome = WORLD_BIOMES[i];
    if (!biome) continue;
    const [m, r, h, reach] = BIOME_CLIMATE[biome];
    const dm = moisture - m;
    const dr = ruggedness - r;
    const dh = heat - h;
    const value = Math.exp(-sharpness * (dm * dm + dr * dr + dh * dh - reach));
    raw[i] = value;
    total += value;
  }
  const invTotal = total > 0 ? 1 / total : 1;
  const calm = spawnCalm(layout, point);
  const invCalm = 1 - calm;
  const weights: Record<WorldBiome, number> = {
    campo: (raw[0] ?? 0) * invTotal * invCalm + calm,
    campoFlorido: (raw[1] ?? 0) * invTotal * invCalm,
    floresta: (raw[2] ?? 0) * invTotal * invCalm,
    bosque: (raw[3] ?? 0) * invTotal * invCalm,
    planicie: (raw[4] ?? 0) * invTotal * invCalm,
    capimAlto: (raw[5] ?? 0) * invTotal * invCalm,
    pantano: (raw[6] ?? 0) * invTotal * invCalm,
    pedreira: (raw[7] ?? 0) * invTotal * invCalm,
    deserto: (raw[8] ?? 0) * invTotal * invCalm,
    vulcanico: (raw[9] ?? 0) * invTotal * invCalm,
  };
  return weights;
}

export function dominantBiome(weights: BiomeWeights): WorldBiome {
  return WORLD_BIOMES.reduce((best, biome) => (weights[biome] > weights[best] ? biome : best));
}

export function pickBiome(weights: BiomeWeights, roll: number): WorldBiome {
  let ceiling = 0;
  for (const biome of WORLD_BIOMES) {
    ceiling += weights[biome];
    if (roll < ceiling) return biome;
  }
  return dominantBiome(weights);
}

export function blendBiomes(weights: BiomeWeights, values: BiomeWeights): number {
  let sum = 0;
  for (const biome of WORLD_BIOMES) {
    const w = weights[biome];
    if (w > 0) sum += w * values[biome];
  }
  return sum;
}

function networkField(
  layout: WorldMapLayout,
  point: PlanarPoint,
  [cellM, detailCellM, salt]: readonly [number, number, number],
): number {
  const share = TRAIL_FIELD.DETAIL_SHARE;
  const [shiftX, shiftZ] = TRAIL_FIELD.LATTICE_SHIFT;
  const shifted = { x: point.x + cellM * shiftX, z: point.z + cellM * shiftZ };
  return (
    periodicValueNoise(layout, shifted, cellM, salt) * (1 - share) +
    periodicValueNoise(layout, shifted, detailCellM, salt + 1) * share
  );
}

function trailLevel(layout: WorldMapLayout, point: PlanarPoint, spawnLevel: number): number {
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  const pull =
    1 -
    smoothstep(
      TRAIL_FIELD.SPAWN_PULL_INNER_M,
      TRAIL_FIELD.SPAWN_PULL_OUTER_M,
      Math.hypot(delta.x, delta.z),
    );
  return TRAIL_FIELD.MEDIAN_LEVEL + (spawnLevel - TRAIL_FIELD.MEDIAN_LEVEL) * pull;
}

const SPAWN_TRAIL_LEVELS = new WeakMap<WorldMapLayout, Float64Array>();

function spawnTrailLevelsFor(layout: WorldMapLayout): Float64Array {
  const cached = SPAWN_TRAIL_LEVELS.get(layout);
  if (cached) return cached;
  const center = worldSpawnSite(layout).center;
  const levels = new Float64Array(TRAIL_FIELD.NETWORKS.length);
  for (let i = 0; i < TRAIL_FIELD.NETWORKS.length; i += 1) {
    const network = TRAIL_FIELD.NETWORKS[i];
    if (network) levels[i] = networkField(layout, center, network);
  }
  SPAWN_TRAIL_LEVELS.set(layout, levels);
  return levels;
}

function distanceToTrail(
  layout: WorldMapLayout,
  point: PlanarPoint,
  network: readonly [number, number, number],
  spawnLevel: number,
): number {
  return isolineDistance(
    (probe) => networkField(layout, probe, network) - trailLevel(layout, probe, spawnLevel),
    point,
    TRAIL_FIELD.GRADIENT_PROBE_M,
  );
}

export function sampleTrailWeight(
  layout: WorldMapLayout,
  point: PlanarPoint,
  weights: BiomeWeights = sampleBiomeWeights(layout, point),
): number {
  const affinity = blendBiomes(weights, BIOME_TRAIL_AFFINITY);
  const width = TRAIL_FIELD.HALF_WIDTH_M * affinity;
  const levels = spawnTrailLevelsFor(layout);
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < TRAIL_FIELD.NETWORKS.length; i += 1) {
    const network = TRAIL_FIELD.NETWORKS[i];
    if (!network) continue;
    const distance = distanceToTrail(layout, point, network, levels[i] ?? 0);
    if (distance < nearest) nearest = distance;
  }
  const onTrail = 1 - smoothstep(width, width + TRAIL_FIELD.FADE_M, nearest);
  if (onTrail <= 0) return 0;
  const land = smoothstep(
    TRAIL_FIELD.MIN_LAND_HEIGHT_M,
    TRAIL_FIELD.MIN_LAND_HEIGHT_M + TRAIL_FIELD.LAND_FADE_M,
    sampleNaturalHeight(layout, point),
  );
  const welcome = smoothstep(TRAIL_FIELD.AFFINITY_START, TRAIL_FIELD.AFFINITY_FULL, affinity);
  return onTrail * land * welcome;
}
