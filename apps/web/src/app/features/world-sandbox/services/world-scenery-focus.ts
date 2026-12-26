import {
  type SceneryDetail,
  SCENERY_DISTANCE_M,
  sceneryDetailAt,
  sceneryReachM,
  treeRoll,
} from './world-scenery-detail.model';
import {
  FULL_DETAIL_SMALL_DISTANCE_M,
  FULL_DETAIL_TREE_DISTANCE_M,
  WORLD_FULL_DETAIL,
} from './world-full-detail.model';
import type { SceneryPlacement } from './world-scenery.model';
import type { TemplateAccumulator } from './world-scenery.view';

export interface FocusPoint {
  readonly x: number;
  readonly z: number;
}

export interface RegionBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** Nível de cada planta pela distância dela até o herói; sem herói ainda, pelo pedaço. */
export function placementDetail(
  focus: FocusPoint | null,
  placement: SceneryPlacement,
  near: boolean,
  meioMaxRing: number,
  full: boolean = WORLD_FULL_DETAIL,
  heightM = Number.POSITIVE_INFINITY,
): SceneryDetail {
  if (!focus) return full || near ? 'meio' : 'longe';
  const distanceM = Math.hypot(placement.x - focus.x, placement.z - focus.z);
  const roll = treeRoll(placement.x, placement.z);
  return full
    ? fullDetailAt(distanceM, roll, heightM)
    : sceneryDetailAt(distanceM, roll, meioMaxRing);
}

/**
 * Detalhe máximo: malha pelo tamanho na tela (ver `FULL_DETAIL_TREE_DISTANCE_M` e, para o que
 * é baixinho, `FULL_DETAIL_SMALL_DISTANCE_M`).
 */
function fullDetailAt(distanceM: number, roll: number, heightM: number): SceneryDetail {
  const small = heightM <= FULL_DETAIL_SMALL_DISTANCE_M.maxHeightM;
  const { perto, meio, band } = small ? FULL_DETAIL_SMALL_DISTANCE_M : FULL_DETAIL_TREE_DISTANCE_M;
  const shift = roll * band;
  if (distanceM < perto + shift) return 'perto';
  const farShift = small ? (roll - 0.5) * FULL_DETAIL_SMALL_DISTANCE_M.cardBand : shift;
  return distanceM < meio + farShift ? 'meio' : 'longe';
}

export function boundsOfBuckets(buckets: Iterable<TemplateAccumulator>): RegionBounds | undefined {
  let bounds: RegionBounds | undefined;
  for (const bucket of buckets) {
    bounds = {
      minX: Math.min(bounds?.minX ?? Infinity, bucket.minX),
      maxX: Math.max(bounds?.maxX ?? -Infinity, bucket.maxX),
      minZ: Math.min(bounds?.minZ ?? Infinity, bucket.minZ),
      maxZ: Math.max(bounds?.maxZ ?? -Infinity, bucket.maxZ),
    };
  }
  return bounds;
}

function distanceToBounds(bounds: RegionBounds, point: FocusPoint): number {
  const dx = Math.max(bounds.minX - point.x, 0, point.x - bounds.maxX);
  const dz = Math.max(bounds.minZ - point.z, 0, point.z - bounds.maxZ);
  return Math.hypot(dx, dz);
}

function farthestInBounds(bounds: RegionBounds, point: FocusPoint): number {
  const dx = Math.max(Math.abs(point.x - bounds.minX), Math.abs(point.x - bounds.maxX));
  const dz = Math.max(Math.abs(point.z - bounds.minZ), Math.abs(point.z - bounds.maxZ));
  return Math.hypot(dx, dz);
}

/**
 * Detalhe máximo: só a região que tem árvore perto de uma das duas trocas (60 m ou 300 m)
 * precisa ser remontada; as outras ficam iguais por mais que o herói ande.
 */
function straddlesFullDetailSwap(bounds: RegionBounds, point: FocusPoint): boolean {
  const { refocus } = FULL_DETAIL_TREE_DISTANCE_M;
  const nearest = distanceToBounds(bounds, point);
  const farthest = farthestInBounds(bounds, point);
  const small = FULL_DETAIL_SMALL_DISTANCE_M;
  const tree = FULL_DETAIL_TREE_DISTANCE_M;
  // Cada troca vale de onde começa até onde termina (as plantas trocam espalhadas nessa faixa).
  const swaps: readonly (readonly [number, number])[] = [
    [tree.perto, tree.perto + tree.band],
    [tree.meio, tree.meio + tree.band],
    [small.perto, small.perto + small.band],
    [small.meio - small.cardBand / 2, small.meio + small.cardBand / 2],
  ];
  return swaps.some(([from, to]) => nearest <= to + refocus && farthest >= from - refocus);
}

/** A região tem árvore que pode trocar de versão entre o foco antigo e o novo. */
export function regionNeedsRefocus(
  bounds: RegionBounds | undefined,
  before: FocusPoint,
  after: FocusPoint,
  meioMaxRing: number,
  full: boolean = WORLD_FULL_DETAIL,
): boolean {
  if (!bounds) return false;
  if (full) {
    return straddlesFullDetailSwap(bounds, before) || straddlesFullDetailSwap(bounds, after);
  }
  const reach = sceneryReachM(meioMaxRing) + SCENERY_DISTANCE_M.refocus;
  return distanceToBounds(bounds, before) < reach || distanceToBounds(bounds, after) < reach;
}

export function movedEnough(
  before: FocusPoint | null,
  after: FocusPoint,
  full: boolean = WORLD_FULL_DETAIL,
): boolean {
  if (!before) return true;
  const stepM = full ? FULL_DETAIL_TREE_DISTANCE_M.refocus : SCENERY_DISTANCE_M.refocus;
  return Math.hypot(after.x - before.x, after.z - before.z) >= stepM;
}
