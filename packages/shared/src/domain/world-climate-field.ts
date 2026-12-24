import { earthCoordinatesAt } from './world-earth-map';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { periodicValueNoise } from './world-periodic-noise';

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
  LAPSE_C_PER_M: 0.0065,
  TREE_LINE_C: 2,
  SNOW_LINE_C: -10,
  /** Tamanhos horizontais em fração da volta norte–sul do planeta: crescem com o mapa (§12). */
  MOISTURE_NOISE: { CELL_SHARE: 0.3, DETAIL_CELL_SHARE: 0.09, SALT: 3_101, DETAIL_SALT: 3_109 },
  MOISTURE_NOISE_SPAN: [0.25, 0.75],
  DETAIL_SHARE: 0.3,
  SEA_BONUS: 0.25,
  SEA_REACH_SHARE: 0.06,
  SHADOW_PROBE_SHARE: 0.15,
  SHADOW_STEPS: 6,
  SHADOW_MAX: 0.4,
  SHADOW_FULL_RISE_M: 150,
  WINDWARD_MAX: 0.15,
  WINDWARD_FULL_RISE_M: 30,
  COARSE_CELLS: 160,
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

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Volta norte–sul do planeta em metros (do polo sul ao polo norte e de volta à costura). */
export function planetSpanM(layout: WorldMapLayout): number {
  return worldPeriod(layout).z;
}

/** Lado da célula da grade grossa do clima. */
export function coarseCellM(layout: WorldMapLayout): number {
  return planetSpanM(layout) / CLIMATE_FIELD.COARSE_CELLS;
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

export function baseMoisture(layout: WorldMapLayout, point: PlanarPoint): number {
  const { MOISTURE_NOISE: noise, MOISTURE_NOISE_SPAN: span, DETAIL_SHARE } = CLIMATE_FIELD;
  const planet = planetSpanM(layout);
  const broad = periodicValueNoise(layout, point, noise.CELL_SHARE * planet, noise.SALT);
  const detail = periodicValueNoise(
    layout,
    point,
    noise.DETAIL_CELL_SHARE * planet,
    noise.DETAIL_SALT,
  );
  const mixed = broad * (1 - DETAIL_SHARE) + detail * DETAIL_SHARE;
  return span[0] + mixed * (span[1] - span[0]);
}

export function shiftFromRise(barrierM: number, aheadRiseM: number): number {
  const field = CLIMATE_FIELD;
  const shadow = smoothstep(0, field.SHADOW_FULL_RISE_M, barrierM) * field.SHADOW_MAX;
  const windward = smoothstep(0, field.WINDWARD_FULL_RISE_M, aheadRiseM) * field.WINDWARD_MAX;
  return windward - shadow;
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
    const offset =
      (upwind * field.SHADOW_PROBE_SHARE * planetSpanM(layout) * step) / field.SHADOW_STEPS;
    barrier = Math.max(barrier, heightAt({ x: point.x + offset, z: point.z }) - here);
  }
  const ahead = heightAt({ x: point.x - upwind * coarseCellM(layout), z: point.z });
  return shiftFromRise(barrier, ahead - here);
}
