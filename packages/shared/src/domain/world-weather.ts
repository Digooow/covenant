import type {
  WorldWeatherCell,
  WorldWeatherCondition,
  WorldWeatherSample,
} from '../schemas/world-weather.schemas';
import { type EarthCoordinates, wrapLongitude } from './world-earth-map';
import { sunEquatorial } from './sky-ephemeris';

/** Regiões e regras do clima real (MEL-62, docs/design-de-jogo/ceu-e-clima-real.md §4 e §5). */
export const WORLD_WEATHER = {
  CELL_DEG: 2.5,
  GLOBAL_CELL_DEG: 20,
  CELL_TTL_SEC: 15 * 60,
  GLOBAL_TTL_SEC: 60 * 60,
  ALERT_TTL_SEC: 5 * 60,
  CLIMATE_TTL_SEC: 6 * 60 * 60,
  CLIMATE_PAST_DAYS: 30,
  MAX_STALE_SEC: 24 * 60 * 60,
  DAILY_WEIGHT_BUDGET: 8_000,
  CLIENT_REFRESH_MS: 5 * 60 * 1000,
  TRANSITION_SEC: 20,
  SNOW_MAX_TEMP_C: 1,
} as const;

const LAT_SPAN = 180;
const LON_SPAN = 360;
const HALF_LAT = 90;
const HALF_LON = 180;

function rowsFor(cellDeg: number): number {
  return Math.round(LAT_SPAN / cellDeg);
}

function columnsFor(cellDeg: number): number {
  return Math.round(LON_SPAN / cellDeg);
}

function cellAt(row: number, column: number, cellDeg: number): WorldWeatherCell {
  const rows = rowsFor(cellDeg);
  const columns = columnsFor(cellDeg);
  const safeRow = Math.max(0, Math.min(rows - 1, row));
  const safeColumn = ((column % columns) + columns) % columns;
  return {
    id: `c${safeRow}_${safeColumn}`,
    latDeg: -HALF_LAT + (safeRow + 0.5) * cellDeg,
    lonDeg: -HALF_LON + (safeColumn + 0.5) * cellDeg,
  };
}

function rowColumnOf(earth: EarthCoordinates, cellDeg: number): readonly [number, number] {
  return [
    Math.floor((earth.latDeg + HALF_LAT) / cellDeg),
    Math.floor((wrapLongitude(earth.lonDeg) + HALF_LON) / cellDeg),
  ];
}

/** Célula fina (2,5°) que contém o ponto. */
export function weatherCellFor(
  earth: EarthCoordinates,
  cellDeg: number = WORLD_WEATHER.CELL_DEG,
): WorldWeatherCell {
  const [row, column] = rowColumnOf(earth, cellDeg);
  return cellAt(row, column, cellDeg);
}

/** As 8 vizinhas da célula (sem repetir nos polos), para misturar o clima. */
export function weatherNeighborCells(
  earth: EarthCoordinates,
  cellDeg: number = WORLD_WEATHER.CELL_DEG,
): readonly WorldWeatherCell[] {
  const [row, column] = rowColumnOf(earth, cellDeg);
  const center = cellAt(row, column, cellDeg).id;
  const seen = new Set<string>([center]);
  const cells: WorldWeatherCell[] = [];
  for (const dr of [-1, 0, 1]) {
    for (const dc of [-1, 0, 1]) {
      const cell = cellAt(row + dr, column + dc, cellDeg);
      if (seen.has(cell.id)) continue;
      seen.add(cell.id);
      cells.push(cell);
    }
  }
  return cells;
}

/** Centros da grade global grossa (20°: 18 × 9 = 162 pontos). */
export function globalWeatherCells(
  cellDeg: number = WORLD_WEATHER.GLOBAL_CELL_DEG,
): readonly WorldWeatherCell[] {
  return Array.from({ length: rowsFor(cellDeg) * columnsFor(cellDeg) }, (_, index) =>
    cellAt(Math.floor(index / columnsFor(cellDeg)), index % columnsFor(cellDeg), cellDeg),
  );
}

type ConditionRange = readonly [maxCode: number, condition: WorldWeatherCondition];

/** Código de tempo WMO 4677 (o que a Open-Meteo usa) para a condição do jogo. */
const WMO_RANGES: readonly ConditionRange[] = [
  [0, 'clear'],
  [2, 'partly'],
  [3, 'overcast'],
  [48, 'fog'],
  [57, 'drizzle'],
  [67, 'rain'],
  [77, 'snow'],
  [82, 'rain'],
  [86, 'snow'],
  [99, 'thunderstorm'],
];

export function weatherConditionForCode(code: number): WorldWeatherCondition {
  return WMO_RANGES.find(([max]) => code <= max)?.[1] ?? 'clear';
}

const FALLBACK = {
  TROPIC_LAT: 23.44,
  BASE_CLOUD: 0.35,
  WINTER_CLOUD: 0.3,
  TEMP_EQUATOR_C: 27,
  TEMP_DROP_PER_DEG: 0.45,
  SEASON_SWING_C: 8,
  WIND_MPS: 4,
  VISIBILITY_M: 24_000,
  CLOUD_SPLIT: { LOW: 0.6, MID: 0.4, HIGH: 0.3 },
  PARTLY_CODE: 2,
  OVERCAST_CODE: 3,
  CLEAR_CODE: 0,
  OVERCAST_AT: 0.7,
  PARTLY_AT: 0.2,
  PREVAILING_FROM_DEG: { TROPICS: 90, MID: 270 },
  MID_LAT_LIMIT: 30,
} as const;

function codeForCloud(cloud: number): number {
  if (cloud >= FALLBACK.OVERCAST_AT) return FALLBACK.OVERCAST_CODE;
  if (cloud >= FALLBACK.PARTLY_AT) return FALLBACK.PARTLY_CODE;
  return FALLBACK.CLEAR_CODE;
}

/**
 * Clima de reserva sem internet (§4.4): determinístico pela latitude e estação, sem chuva
 * forte nem tempestade. Inverno em latitudes médias fica mais nublado e mais frio.
 */
export function fallbackWeatherSample(earth: EarthCoordinates, utcMs: number): WorldWeatherSample {
  const sunDec = sunEquatorial(utcMs).decDeg;
  const season = Math.sign(earth.latDeg || 1) * (sunDec / FALLBACK.TROPIC_LAT);
  const absLat = Math.abs(earth.latDeg);
  const midLatitude = Math.min(
    1,
    Math.max(0, (absLat - FALLBACK.TROPIC_LAT) / FALLBACK.TROPIC_LAT),
  );
  const cloud = Math.min(
    1,
    FALLBACK.BASE_CLOUD + FALLBACK.WINTER_CLOUD * midLatitude * Math.max(0, -season),
  );
  const code = codeForCloud(cloud);
  return {
    latDeg: earth.latDeg,
    lonDeg: wrapLongitude(earth.lonDeg),
    condition: weatherConditionForCode(code),
    weatherCode: code,
    cloudCover: cloud,
    cloudLow: cloud * FALLBACK.CLOUD_SPLIT.LOW,
    cloudMid: cloud * FALLBACK.CLOUD_SPLIT.MID,
    cloudHigh: cloud * FALLBACK.CLOUD_SPLIT.HIGH,
    precipitationMmH: 0,
    snowfallCmH: 0,
    temperatureC:
      FALLBACK.TEMP_EQUATOR_C -
      FALLBACK.TEMP_DROP_PER_DEG * absLat +
      FALLBACK.SEASON_SWING_C * season,
    windSpeedMps: FALLBACK.WIND_MPS,
    windGustMps: FALLBACK.WIND_MPS * 1.5,
    windFromDeg:
      absLat < FALLBACK.MID_LAT_LIMIT
        ? FALLBACK.PREVAILING_FROM_DEG.TROPICS
        : FALLBACK.PREVAILING_FROM_DEG.MID,
    visibilityM: FALLBACK.VISIBILITY_M,
  };
}

const NUMERIC_KEYS = [
  'cloudCover',
  'cloudLow',
  'cloudMid',
  'cloudHigh',
  'precipitationMmH',
  'snowfallCmH',
  'temperatureC',
  'windSpeedMps',
  'windGustMps',
  'visibilityM',
] as const;

type BlendedNumbers = Record<(typeof NUMERIC_KEYS)[number], number>;

export interface BlendedWeather extends BlendedNumbers {
  /** Vento para onde sopra (unitário no plano: x leste, z norte), ponderado pela força. */
  readonly windToX: number;
  readonly windToZ: number;
  /** Condição da amostra de maior peso (chuva, neve, tempestade não se misturam). */
  readonly condition: WorldWeatherCondition;
}

const DEG = Math.PI / 180;

function angularDistanceDeg(a: EarthCoordinates, b: EarthCoordinates): number {
  const dLat = a.latDeg - b.latDeg;
  const dLon = wrapLongitude(a.lonDeg - b.lonDeg) * Math.cos(((a.latDeg + b.latDeg) / 2) * DEG);
  return Math.hypot(dLat, dLon);
}

/** Mistura as amostras pelo inverso da distância ao ponto (§5.5). */
export function blendWeatherSamples(
  point: EarthCoordinates,
  samples: readonly WorldWeatherSample[],
): BlendedWeather | null {
  if (samples.length === 0) return null;
  const weights = samples.map((sample) => 1 / (0.25 + angularDistanceDeg(point, sample) ** 2));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const mix = (pick: (sample: WorldWeatherSample) => number): number =>
    samples.reduce((sum, sample, index) => sum + pick(sample) * (weights[index] ?? 0), 0) / total;
  const numbers = Object.fromEntries(
    NUMERIC_KEYS.map((key) => [key, mix((sample) => sample[key])]),
  ) as BlendedNumbers;
  const toX = mix((s) => -Math.sin(s.windFromDeg * DEG) * s.windSpeedMps);
  const toZ = mix((s) => -Math.cos(s.windFromDeg * DEG) * s.windSpeedMps);
  const length = Math.hypot(toX, toZ);
  let strongest = 0;
  weights.forEach((weight, index) => {
    if (weight > (weights[strongest] ?? 0)) strongest = index;
  });
  return {
    ...numbers,
    windToX: length > 0 ? toX / length : 0,
    windToZ: length > 0 ? toZ / length : 0,
    condition: samples[strongest]?.condition ?? 'clear',
  };
}
