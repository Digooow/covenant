import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod, wrappedPlanarDelta } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';
import { sampleGridBiomeWeights } from './world-biome-grid';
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

export const BIOME_FIELD = {
  /** Distorção da borda dos biomas: uma onda que cresce com o planeta e outra local fixa. */
  WARP: {
    CELL_SHARE: 0.038,
    AMPLITUDE_SHARE: 0.011,
    LOCAL_CELL_M: 380,
    LOCAL_AMPLITUDE_M: 110,
    SALT_X: 907,
    SALT_Z: 919,
    LOCAL_SALT_X: 929,
    LOCAL_SALT_Z: 937,
  },
  SPAWN_CALM_INNER_M: 80,
  SPAWN_CALM_OUTER_M: 210,
  SPAWN_CALM_WOBBLE_M: 55,
  SPAWN_CALM_WOBBLE_CELL_M: 190,
  /** Campos vulcânicos (pontos quentes), em fração da volta do planeta. */
  VOLCANIC: {
    CELL_SHARE: 0.1,
    DETAIL_CELL_SHARE: 0.031,
    SALT: 1_301,
    DETAIL_SALT: 1_309,
    DETAIL_SHARE: 0.3,
    RAMP: [0.77, 0.83],
  },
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
  const warp = BIOME_FIELD.WARP;
  const planet = worldPeriod(layout).z;
  const cell = warp.CELL_SHARE * planet;
  const amplitude = warp.AMPLITUDE_SHARE * planet;
  const shift = (cellM: number, salt: number, amplitudeM: number): number =>
    (periodicValueNoise(layout, point, cellM, salt) - 0.5) * 2 * amplitudeM;
  return {
    x:
      point.x +
      shift(cell, warp.SALT_X, amplitude) +
      shift(warp.LOCAL_CELL_M, warp.LOCAL_SALT_X, warp.LOCAL_AMPLITUDE_M),
    z:
      point.z +
      shift(cell, warp.SALT_Z, amplitude) +
      shift(warp.LOCAL_CELL_M, warp.LOCAL_SALT_Z, warp.LOCAL_AMPLITUDE_M),
  };
}

function spawnCalm(layout: WorldMapLayout, point: PlanarPoint): number {
  const { SPAWN_CALM_INNER_M, SPAWN_CALM_OUTER_M, SPAWN_CALM_WOBBLE_M, WARP } = BIOME_FIELD;
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  const wobbleCell = BIOME_FIELD.SPAWN_CALM_WOBBLE_CELL_M;
  const wobble = (periodicValueNoise(layout, point, wobbleCell, WARP.SALT_X) - 0.5) * 2;
  const distance = Math.hypot(delta.x, delta.z) + wobble * SPAWN_CALM_WOBBLE_M;
  return 1 - smoothstep(SPAWN_CALM_INNER_M, SPAWN_CALM_OUTER_M, distance);
}

/** Intensidade do campo vulcânico (0 a 1), independente do clima (pontos quentes). */
export function sampleVolcanicField(layout: WorldMapLayout, point: PlanarPoint): number {
  const volcanic = BIOME_FIELD.VOLCANIC;
  const planet = worldPeriod(layout).z;
  const broad = periodicValueNoise(layout, point, volcanic.CELL_SHARE * planet, volcanic.SALT);
  const detail = periodicValueNoise(
    layout,
    point,
    volcanic.DETAIL_CELL_SHARE * planet,
    volcanic.DETAIL_SALT,
  );
  const mixed = broad * (1 - volcanic.DETAIL_SHARE) + detail * volcanic.DETAIL_SHARE;
  return smoothstep(volcanic.RAMP[0], volcanic.RAMP[1], mixed);
}

/**
 * Pesos dos biomas no ponto pelas leis de coerência (relevo → clima → bioma,
 * docs/design-de-jogo/coerencia-bioma-relevo-clima.md). A borda entre biomas segue o clima
 * com uma leve distorção de domínio; a praça e a faixa calma em volta continuam `campo`.
 */
export function sampleBiomeWeights(layout: WorldMapLayout, point: PlanarPoint): BiomeWeights {
  const weights = sampleGridBiomeWeights(
    layout,
    warpedPoint(layout, point),
    WORLD_BIOMES,
    (probe) => sampleVolcanicField(layout, probe),
  );
  const calm = spawnCalm(layout, point);
  if (calm <= 0) return weights;
  const invCalm = 1 - calm;
  for (const biome of WORLD_BIOMES) weights[biome] *= invCalm;
  weights.campo += calm;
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
