import { DEFAULT_WORLD_MAP_ID, type WorldMapId } from '../schemas/world-sync.schemas';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';

/**
 * Mapa do jogo como miniatura da Terra (MEL-62, docs/design-de-jogo/ceu-e-clima-real.md §1):
 * `+x` (leste) cobre os 360° de longitude e `+z` (norte) os 180° de latitude, com a praça
 * (origem) presa numa âncora real. A volta norte–sul do mapa vira a costura dos polos.
 */
export interface EarthCoordinates {
  readonly latDeg: number;
  readonly lonDeg: number;
}

const FULL_TURN_DEG = 360;
const HALF_TURN_DEG = 180;
const QUARTER_TURN_DEG = 90;
const HOURS_PER_DAY = 24;
const DEG_PER_HOUR = FULL_TURN_DEG / HOURS_PER_DAY;
const MS_PER_HOUR = 3_600_000;

/** Âncora da praça de cada mapa: Joinville (SC) no mapa atual. */
const JOINVILLE: EarthCoordinates = { latDeg: -26.3, lonDeg: -48.85 };

export const WORLD_EARTH_ANCHORS: Readonly<Partial<Record<WorldMapId, EarthCoordinates>>> = {
  [DEFAULT_WORLD_MAP_ID]: JOINVILLE,
};

function wrapSymmetric(value: number, half: number): number {
  const span = half * 2;
  return ((((value + half) % span) + span) % span) - half;
}

/** Longitude em `[-180, 180)`. */
export function wrapLongitude(lonDeg: number): number {
  return wrapSymmetric(lonDeg, HALF_TURN_DEG);
}

/** Latitude em `[-90, 90)`, com a volta no polo (quem passa do norte reaparece no sul). */
export function wrapLatitude(latDeg: number): number {
  return wrapSymmetric(latDeg, QUARTER_TURN_DEG);
}

export function worldEarthAnchor(layout: WorldMapLayout): EarthCoordinates {
  return WORLD_EARTH_ANCHORS[layout.mapId] ?? JOINVILLE;
}

/** Ponto do mapa (metros) para latitude e longitude reais. */
export function earthCoordinatesAt(layout: WorldMapLayout, point: PlanarPoint): EarthCoordinates {
  const period = worldPeriod(layout);
  const anchor = worldEarthAnchor(layout);
  return {
    latDeg: wrapLatitude(anchor.latDeg + (HALF_TURN_DEG * point.z) / period.z),
    lonDeg: wrapLongitude(anchor.lonDeg + (FULL_TURN_DEG * point.x) / period.x),
  };
}

/** Latitude e longitude reais para o ponto do mapa mais próximo da praça. */
export function worldPointForEarth(layout: WorldMapLayout, earth: EarthCoordinates): PlanarPoint {
  const period = worldPeriod(layout);
  const anchor = worldEarthAnchor(layout);
  return {
    x: (period.x * wrapLongitude(earth.lonDeg - anchor.lonDeg)) / FULL_TURN_DEG,
    z: (period.z * wrapLatitude(earth.latDeg - anchor.latDeg)) / HALF_TURN_DEG,
  };
}

/** Hora solar média local (0 a 24) da longitude, sem fuso nem horário de verão. */
export function localSolarHour(utcMs: number, lonDeg: number): number {
  const utcHour = (((utcMs / MS_PER_HOUR) % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
  return (((utcHour + lonDeg / DEG_PER_HOUR) % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
}
