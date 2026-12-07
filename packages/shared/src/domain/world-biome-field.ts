import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';
import { periodicValueNoise } from './world-terrain-surface';

export const WORLD_BIOMES = [
  'campo',
  'floresta',
  'planicie',
  'capimAlto',
  'pedreira',
  'deserto',
] as const;
export type WorldBiome = (typeof WORLD_BIOMES)[number];
export type BiomeWeights = Readonly<Record<WorldBiome, number>>;

type ClimateCenter = readonly [moisture: number, ruggedness: number];
type ClimateNiche = readonly [moisture: number, ruggedness: number, reach: number];

export const BIOME_CLIMATE: Readonly<Record<WorldBiome, ClimateNiche>> = {
  campo: [0.5, 0.45, 0.05],
  floresta: [0.85, 0.5, 0.02],
  planicie: [0.28, 0.22, 0],
  capimAlto: [0.62, 0.12, 0],
  pedreira: [0.45, 1, -0.06],
  deserto: [0.05, 0.55, -0.01],
};

export const BIOME_FIELD = {
  MOISTURE: { CELL_M: 520, DETAIL_CELL_M: 170, SALT: 701, DETAIL_SALT: 709 },
  RUGGEDNESS: { CELL_M: 610, DETAIL_CELL_M: 190, SALT: 811, DETAIL_SALT: 821 },
  WARP: { CELL_M: 240, AMPLITUDE_M: 70, SALT_X: 907, SALT_Z: 919 },
  DETAIL_SHARE: 0.3,
  CONTRAST: 2.2,
  SHARPNESS: 70,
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
} as const;

export const BIOME_TRAIL_AFFINITY: BiomeWeights = {
  campo: 1,
  floresta: 0.7,
  planicie: 1,
  capimAlto: 0.85,
  pedreira: 0.9,
  deserto: 0.45,
};

const SPAWN_BIOME: WorldBiome = 'campo';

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

interface ClimateLayer {
  readonly CELL_M: number;
  readonly DETAIL_CELL_M: number;
  readonly SALT: number;
  readonly DETAIL_SALT: number;
}

function climateValue(layout: WorldMapLayout, point: PlanarPoint, layer: ClimateLayer): number {
  const share = BIOME_FIELD.DETAIL_SHARE;
  const broad = periodicValueNoise(layout, point, layer.CELL_M, layer.SALT);
  const detail = periodicValueNoise(layout, point, layer.DETAIL_CELL_M, layer.DETAIL_SALT);
  const mixed = broad * (1 - share) + detail * share;
  return clamp01(0.5 + (mixed - 0.5) * BIOME_FIELD.CONTRAST);
}

export function sampleClimate(layout: WorldMapLayout, point: PlanarPoint): ClimateCenter {
  const warped = warpedPoint(layout, point);
  return [
    climateValue(layout, warped, BIOME_FIELD.MOISTURE),
    climateValue(layout, warped, BIOME_FIELD.RUGGEDNESS),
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
  const [moisture, ruggedness] = sampleClimate(layout, point);
  const raw = WORLD_BIOMES.map((biome) => {
    const [centerMoisture, centerRuggedness, reach] = BIOME_CLIMATE[biome];
    const distanceSq = (moisture - centerMoisture) ** 2 + (ruggedness - centerRuggedness) ** 2;
    return Math.exp(-BIOME_FIELD.SHARPNESS * (distanceSq - reach));
  });
  const total = raw.reduce((sum, value) => sum + value, 0) || 1;
  const calm = spawnCalm(layout, point);
  return Object.fromEntries(
    WORLD_BIOMES.map((biome, index) => {
      const natural = (raw[index] ?? 0) / total;
      const target = biome === SPAWN_BIOME ? 1 : 0;
      return [biome, natural + (target - natural) * calm];
    }),
  ) as BiomeWeights;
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
  return WORLD_BIOMES.reduce((sum, biome) => sum + weights[biome] * values[biome], 0);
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

function distanceToTrail(
  layout: WorldMapLayout,
  point: PlanarPoint,
  network: readonly [number, number, number],
): number {
  const probe = TRAIL_FIELD.GRADIENT_PROBE_M;
  const spawnLevel = networkField(layout, worldSpawnSite(layout).center, network);
  const at = (x: number, z: number) =>
    networkField(layout, { x, z }, network) - trailLevel(layout, { x, z }, spawnLevel);
  const value = at(point.x, point.z);
  const dx = (at(point.x + probe, point.z) - at(point.x - probe, point.z)) / (2 * probe);
  const dz = (at(point.x, point.z + probe) - at(point.x, point.z - probe)) / (2 * probe);
  return Math.abs(value) / Math.max(Math.hypot(dx, dz), Number.EPSILON);
}

export function sampleTrailWeight(
  layout: WorldMapLayout,
  point: PlanarPoint,
  weights: BiomeWeights = sampleBiomeWeights(layout, point),
): number {
  const width = TRAIL_FIELD.HALF_WIDTH_M * blendBiomes(weights, BIOME_TRAIL_AFFINITY);
  const nearest = Math.min(
    ...TRAIL_FIELD.NETWORKS.map((network) => distanceToTrail(layout, point, network)),
  );
  const onTrail = 1 - smoothstep(width, width + TRAIL_FIELD.FADE_M, nearest);
  const land = smoothstep(
    TRAIL_FIELD.MIN_LAND_HEIGHT_M,
    TRAIL_FIELD.MIN_LAND_HEIGHT_M + TRAIL_FIELD.LAND_FADE_M,
    sampleNaturalHeight(layout, point),
  );
  return onTrail * land;
}
