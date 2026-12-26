import type { WorldVector3 } from '../schemas/world-sync.schemas';
import {
  type WorldMapLayout,
  worldPeriod,
  wrapCoordinate,
  wrappedPlanarDelta,
} from './world-map-layout';

/**
 * Constantes compartilhadas de alcance visual e linha de visada curva (MEL-61).
 * A curvatura é a mesma aplicada pelo shader no cliente (`PLANET_CURVATURE.RADIUS_M`).
 */
export const WORLD_LONG_RANGE = {
  OPTICAL_ZOOM_LEVELS: [1, 2, 4] as const,
  MAX_PROJECTILE_RANGE_M: 1_500,
  LOS_SAMPLE_STEP_M: 20,
  DEFAULT_PLANET_RADIUS_M: 60_000,
} as const;

export type OpticalZoomLevel = (typeof WORLD_LONG_RANGE.OPTICAL_ZOOM_LEVELS)[number];

export interface CurvedLineOfSightQuery {
  readonly layout: WorldMapLayout;
  readonly from: WorldVector3;
  readonly to: WorldVector3;
  readonly planetRadiusM?: number;
  readonly sampleHeight: (x: number, z: number) => number;
  readonly stepM?: number;
  readonly maxRangeM?: number;
}

/**
 * Queda vertical aparente do solo pela curvatura do planeta em função da distância planar:
 * `d² / (2R)`. Retorna 0 para entradas inválidas ou não positivas.
 */
export function curvatureDropAtDistanceM(
  distanceM: number,
  planetRadiusM: number = WORLD_LONG_RANGE.DEFAULT_PLANET_RADIUS_M,
): number {
  if (!Number.isFinite(distanceM) || !Number.isFinite(planetRadiusM)) return 0;
  if (distanceM <= 0 || planetRadiusM <= 0) return 0;
  return (distanceM * distanceM) / (2 * planetRadiusM);
}

/**
 * Distância máxima até o horizonte óptico para um olho a `eyeHeightM` metros acima do solo:
 * `sqrt(2Rh + h²)`. Retorna 0 para alturas ou raios inválidos/não positivos.
 */
export function opticalHorizonDistanceM(
  eyeHeightM: number,
  planetRadiusM: number = WORLD_LONG_RANGE.DEFAULT_PLANET_RADIUS_M,
): number {
  if (!Number.isFinite(eyeHeightM) || !Number.isFinite(planetRadiusM)) return 0;
  if (eyeHeightM <= 0 || planetRadiusM <= 0) return 0;
  return Math.sqrt(Math.max(0, 2 * planetRadiusM * eyeHeightM + eyeHeightM * eyeHeightM));
}

/** Soma dos horizontes do observador e do alvo (máxima distância de visada mútua sem obstáculos). */
export function mutualHorizonDistanceM(
  eyeHeightM: number,
  targetHeightM: number,
  planetRadiusM: number = WORLD_LONG_RANGE.DEFAULT_PLANET_RADIUS_M,
): number {
  return (
    opticalHorizonDistanceM(eyeHeightM, planetRadiusM) +
    opticalHorizonDistanceM(targetHeightM, planetRadiusM)
  );
}

function isFiniteVector(point: WorldVector3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function exceedsMaxRange(distanceM: number, maxRangeM: number | undefined): boolean {
  if (maxRangeM === undefined) return false;
  if (!Number.isFinite(maxRangeM) || maxRangeM < 0) return true;
  return distanceM > maxRangeM;
}

/**
 * Verifica linha de visada respeitando o envelope toroidal (`wrappedPlanarDelta`) e a queda
 * por curvatura do planeta ao longo do segmento entre `from` e `to`.
 *
 * O alvo é avaliado no referencial tangente do observador (`to.y - drop(D)`), garantindo que
 * um oceano plano bloqueie automaticamente alvos além do horizonte mútuo.
 */
export function hasCurvedLineOfSight(query: CurvedLineOfSightQuery): boolean {
  const { layout, from, to, sampleHeight, maxRangeM } = query;
  if (!isFiniteVector(from) || !isFiniteVector(to)) return false;

  const delta = wrappedPlanarDelta(layout, from, to);
  const planarDist = Math.hypot(delta.x, delta.z);
  const verticalDelta = to.y - from.y;
  const totalDist = Math.hypot(planarDist, verticalDelta);
  if (exceedsMaxRange(totalDist, maxRangeM)) return false;
  if (planarDist <= 0) return true;

  const radiusM = query.planetRadiusM ?? WORLD_LONG_RANGE.DEFAULT_PLANET_RADIUS_M;
  const rawStep = query.stepM ?? WORLD_LONG_RANGE.LOS_SAMPLE_STEP_M;
  const safeStep =
    Number.isFinite(rawStep) && rawStep > 0 ? rawStep : WORLD_LONG_RANGE.LOS_SAMPLE_STEP_M;
  const steps = Math.max(1, Math.ceil(planarDist / safeStep));
  const targetY = to.y - curvatureDropAtDistanceM(planarDist, radiusM);
  const period = worldPeriod(layout);

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = wrapCoordinate(from.x + delta.x * t, period.x);
    const pz = wrapCoordinate(from.z + delta.z * t, period.z);
    const distanceM = planarDist * t;
    const terrainY = sampleHeight(px, pz) - curvatureDropAtDistanceM(distanceM, radiusM);
    const rayY = from.y + (targetY - from.y) * t;
    if (terrainY > rayY) return false;
  }
  return true;
}
