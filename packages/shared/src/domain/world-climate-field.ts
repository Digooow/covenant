import { earthCoordinatesAt } from './world-earth-map';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { periodicValueNoise, wrapCell } from './world-periodic-noise';
import { sampleNaturalHeight } from './world-terrain-field';

/**
 * Clima do gerador (docs/design-de-jogo/coerencia-bioma-relevo-clima.md §1–§3):
 * temperatura pela latitude mapeada e pela altitude, umidade por ruído largo, faixas de
 * circulação da atmosfera, distância do mar e sombra de chuva atrás das serras.
 * Tudo puro e periódico; a parte cara (mar e sombra de chuva) fica numa grade grossa por mapa.
 */
export type HeightSampler = (point: PlanarPoint) => number;

/** `[|latitude| em graus, °C médios anuais ao nível do mar]` (§2). */
export const LATITUDE_TEMPERATURE_C: readonly (readonly [number, number])[] = [
  [0, 27],
  [10, 26],
  [20, 24],
  [30, 19],
  [40, 13],
  [50, 6],
  [60, -1],
  [70, -10],
  [80, -20],
  [90, -27],
];

/** Faixas de chuva da circulação real: `[centro °, meia largura °, parcela de umidade]` (§3). */
export const LATITUDE_MOISTURE_BANDS: readonly (readonly [number, number, number])[] = [
  [0, 12, 0.25],
  [25, 9, -0.3],
  [50, 12, 0.1],
  [86, 18, -0.2],
];

export const CLIMATE_FIELD = {
  LAPSE_C_PER_M: 0.02,
  TREE_LINE_C: 2,
  SNOW_LINE_C: -10,
  MOISTURE_NOISE: { CELL_M: 3_000, DETAIL_CELL_M: 900, SALT: 3_101, DETAIL_SALT: 3_109 },
  MOISTURE_NOISE_SPAN: [0.25, 0.75],
  DETAIL_SHARE: 0.3,
  SEA_BONUS: 0.25,
  SEA_REACH_M: 600,
  SHADOW_PROBE_M: 1_500,
  SHADOW_STEPS: 6,
  SHADOW_MAX: 0.4,
  SHADOW_FULL_RISE_M: 12,
  WINDWARD_MAX: 0.15,
  WINDWARD_FULL_RISE_M: 8,
  GRID_CELL_M: 64,
  EASTERLY_MAX_LAT_DEG: 30,
  POLAR_EASTERLY_MIN_LAT_DEG: 60,
} as const;

export interface ClimateSample {
  readonly latDeg: number;
  readonly heightM: number;
  readonly temperatureC: number;
  readonly moisture: number;
  readonly seaDistanceM: number;
}

interface ClimateGrid {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly seaDistanceM: Float32Array;
  readonly moisture: Float32Array;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function latitudeTemperatureC(latDeg: number): number {
  const abs = Math.min(90, Math.abs(latDeg));
  for (let i = 1; i < LATITUDE_TEMPERATURE_C.length; i += 1) {
    const [lat1, t1] = LATITUDE_TEMPERATURE_C[i] ?? [90, -27];
    if (abs > lat1) continue;
    const [lat0, t0] = LATITUDE_TEMPERATURE_C[i - 1] ?? [0, 27];
    return t0 + ((abs - lat0) / (lat1 - lat0)) * (t1 - t0);
  }
  return LATITUDE_TEMPERATURE_C.at(-1)?.[1] ?? -27;
}

export function temperatureAt(latDeg: number, heightM: number): number {
  return latitudeTemperatureC(latDeg) - CLIMATE_FIELD.LAPSE_C_PER_M * Math.max(0, heightM);
}

export function latitudeMoistureShift(latDeg: number): number {
  const abs = Math.abs(latDeg);
  return LATITUDE_MOISTURE_BANDS.reduce(
    (sum, [center, halfWidth, amount]) =>
      sum + amount * (1 - smoothstep(halfWidth * 0.5, halfWidth, Math.abs(abs - center))),
    0,
  );
}

/** Direção de onde vem o vento dominante (+1 = de leste, −1 = de oeste) (§3). */
export function prevailingWindFromEast(latDeg: number): 1 | -1 {
  const abs = Math.abs(latDeg);
  const westerly =
    abs >= CLIMATE_FIELD.EASTERLY_MAX_LAT_DEG && abs < CLIMATE_FIELD.POLAR_EASTERLY_MIN_LAT_DEG;
  return westerly ? -1 : 1;
}

function baseMoisture(layout: WorldMapLayout, point: PlanarPoint): number {
  const { MOISTURE_NOISE: noise, MOISTURE_NOISE_SPAN: span, DETAIL_SHARE } = CLIMATE_FIELD;
  const broad = periodicValueNoise(layout, point, noise.CELL_M, noise.SALT);
  const detail = periodicValueNoise(layout, point, noise.DETAIL_CELL_M, noise.DETAIL_SALT);
  const mixed = broad * (1 - DETAIL_SHARE) + detail * DETAIL_SHARE;
  return span[0] + mixed * (span[1] - span[0]);
}

/** Sombra de chuva (negativo) ou encosta de barlavento (positivo) pela serra contra o vento. */
export function reliefMoistureShift(
  layout: WorldMapLayout,
  point: PlanarPoint,
  heightAt: HeightSampler,
): number {
  const field = CLIMATE_FIELD;
  const upwind = prevailingWindFromEast(earthCoordinatesAt(layout, point).latDeg);
  const here = heightAt(point);
  let barrier = 0;
  for (let step = 1; step <= field.SHADOW_STEPS; step += 1) {
    const offset = (upwind * field.SHADOW_PROBE_M * step) / field.SHADOW_STEPS;
    barrier = Math.max(barrier, heightAt({ x: point.x + offset, z: point.z }) - here);
  }
  const shadow = smoothstep(0, field.SHADOW_FULL_RISE_M, barrier) * field.SHADOW_MAX;
  const ahead = heightAt({ x: point.x - upwind * field.GRID_CELL_M, z: point.z });
  const windward = smoothstep(0, field.WINDWARD_FULL_RISE_M, ahead - here) * field.WINDWARD_MAX;
  return windward - shadow;
}

const GRID_CACHE = new WeakMap<WorldMapLayout, WeakMap<HeightSampler, ClimateGrid>>();

function chamferPass(dist: Float32Array, cellsX: number, cellsZ: number, cellM: number): void {
  const diagonal = cellM * Math.SQRT2;
  const neighbors: readonly (readonly [number, number, number])[] = [
    [-1, 0, cellM],
    [0, -1, cellM],
    [-1, -1, diagonal],
    [1, -1, diagonal],
  ];
  for (let j = 0; j < cellsZ; j += 1) {
    for (let i = 0; i < cellsX; i += 1) {
      relaxCell(dist, cellsX, cellsZ, i, j, neighbors);
    }
  }
  const mirrored = neighbors.map(([di, dj, cost]) => [-di, -dj, cost] as const);
  for (let j = cellsZ - 1; j >= 0; j -= 1) {
    for (let i = cellsX - 1; i >= 0; i -= 1) {
      relaxCell(dist, cellsX, cellsZ, i, j, mirrored);
    }
  }
}

function relaxCell(
  dist: Float32Array,
  cellsX: number,
  cellsZ: number,
  i: number,
  j: number,
  neighbors: readonly (readonly [number, number, number])[],
): void {
  const index = j * cellsX + i;
  let best = dist[index] ?? 0;
  for (const [di, dj, cost] of neighbors) {
    const other = dist[wrapCell(j + dj, cellsZ) * cellsX + wrapCell(i + di, cellsX)] ?? 0;
    best = Math.min(best, other + cost);
  }
  dist[index] = best;
}

function buildClimateGrid(layout: WorldMapLayout, heightAt: HeightSampler): ClimateGrid {
  const period = worldPeriod(layout);
  const cellsX = Math.max(1, Math.round(period.x / CLIMATE_FIELD.GRID_CELL_M));
  const cellsZ = Math.max(1, Math.round(period.z / CLIMATE_FIELD.GRID_CELL_M));
  const cellM = period.x / cellsX;
  const seaDistanceM = new Float32Array(cellsX * cellsZ);
  const centers: PlanarPoint[] = [];
  for (let j = 0; j < cellsZ; j += 1) {
    for (let i = 0; i < cellsX; i += 1) {
      const center = { x: (i + 0.5) * cellM, z: ((j + 0.5) * period.z) / cellsZ };
      centers.push(center);
      seaDistanceM[j * cellsX + i] = heightAt(center) < layout.waterLevelM ? 0 : Infinity;
    }
  }
  chamferPass(seaDistanceM, cellsX, cellsZ, cellM);
  chamferPass(seaDistanceM, cellsX, cellsZ, cellM);
  const moisture = new Float32Array(cellsX * cellsZ);
  centers.forEach((center, index) => {
    const sea = seaDistanceM[index] ?? Infinity;
    const lat = earthCoordinatesAt(layout, center).latDeg;
    moisture[index] = clamp01(
      baseMoisture(layout, center) +
        latitudeMoistureShift(lat) +
        CLIMATE_FIELD.SEA_BONUS * Math.exp(-sea / CLIMATE_FIELD.SEA_REACH_M) +
        reliefMoistureShift(layout, center, heightAt),
    );
  });
  return { cellsX, cellsZ, seaDistanceM, moisture };
}

function climateGridFor(layout: WorldMapLayout, heightAt: HeightSampler): ClimateGrid {
  let perLayout = GRID_CACHE.get(layout);
  if (!perLayout) {
    perLayout = new WeakMap();
    GRID_CACHE.set(layout, perLayout);
  }
  const cached = perLayout.get(heightAt);
  if (cached) return cached;
  const grid = buildClimateGrid(layout, heightAt);
  perLayout.set(heightAt, grid);
  return grid;
}

function bilinear(grid: ClimateGrid, values: Float32Array, gx: number, gz: number): number {
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = gx - i0;
  const tz = gz - j0;
  const at = (i: number, j: number): number =>
    values[wrapCell(j, grid.cellsZ) * grid.cellsX + wrapCell(i, grid.cellsX)] ?? 0;
  const top = at(i0, j0) * (1 - tx) + at(i0 + 1, j0) * tx;
  const bottom = at(i0, j0 + 1) * (1 - tx) + at(i0 + 1, j0 + 1) * tx;
  return top * (1 - tz) + bottom * tz;
}

const DEFAULT_SAMPLERS = new WeakMap<WorldMapLayout, HeightSampler>();

function defaultSamplerFor(layout: WorldMapLayout): HeightSampler {
  const cached = DEFAULT_SAMPLERS.get(layout);
  if (cached) return cached;
  const sampler: HeightSampler = (probe) => sampleNaturalHeight(layout, probe);
  DEFAULT_SAMPLERS.set(layout, sampler);
  return sampler;
}

/**
 * Clima completo do ponto. `heightAt` é o relevo macro sem bioma (hoje, a altura natural);
 * passe sempre a mesma função para reaproveitar a grade do mapa.
 */
export function sampleWorldClimate(
  layout: WorldMapLayout,
  point: PlanarPoint,
  heightAt: HeightSampler = defaultSamplerFor(layout),
): ClimateSample {
  const grid = climateGridFor(layout, heightAt);
  const period = worldPeriod(layout);
  const gx = (point.x / period.x) * grid.cellsX - 0.5;
  const gz = (point.z / period.z) * grid.cellsZ - 0.5;
  const latDeg = earthCoordinatesAt(layout, point).latDeg;
  const heightM = heightAt(point);
  return {
    latDeg,
    heightM,
    temperatureC: temperatureAt(latDeg, heightM),
    moisture: bilinear(grid, grid.moisture, gx, gz),
    seaDistanceM: bilinear(grid, grid.seaDistanceM, gx, gz),
  };
}
