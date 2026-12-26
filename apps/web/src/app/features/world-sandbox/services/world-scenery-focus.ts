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

export interface FocusPoint {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
}

export interface RegionBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY?: number;
  readonly maxY?: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export function placementDistanceM(
  focus: FocusPoint,
  placement: { readonly x: number; readonly y: number; readonly z: number },
): number {
  const dx = placement.x - focus.x;
  const dz = placement.z - focus.z;
  if (focus.y === undefined) return Math.hypot(dx, dz);
  return Math.hypot(dx, placement.y - focus.y, dz);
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
  const distanceM = placementDistanceM(focus, placement);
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

export interface BucketBoundsLike {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface TransformBucketLike extends BucketBoundsLike {
  readonly matrices: {
    pushTransformY: (
      x: number,
      y: number,
      z: number,
      c: number,
      s: number,
      scaleXZ: number,
      scaleY: number,
    ) => void;
  };
  count: number;
}

export function expandTransformBucket(
  bucket: TransformBucketLike,
  bounds: { readonly radiusXZ: number; readonly minY: number; readonly maxY: number },
  transform: {
    readonly px: number;
    readonly py: number;
    readonly pz: number;
    readonly scale: number;
    readonly squashY: number;
    readonly yawRad: number;
  },
): void {
  const { px, py, pz, scale, squashY, yawRad } = transform;
  const sy = scale * squashY;
  bucket.matrices.pushTransformY(px, py, pz, Math.cos(yawRad), Math.sin(yawRad), scale, sy);
  const padXZ = bounds.radiusXZ * scale;
  const loY = py + bounds.minY * sy;
  const hiY = py + bounds.maxY * sy;
  if (px - padXZ < bucket.minX) bucket.minX = px - padXZ;
  if (px + padXZ > bucket.maxX) bucket.maxX = px + padXZ;
  if (loY < bucket.minY) bucket.minY = loY;
  if (hiY > bucket.maxY) bucket.maxY = hiY;
  if (pz - padXZ < bucket.minZ) bucket.minZ = pz - padXZ;
  if (pz + padXZ > bucket.maxZ) bucket.maxZ = pz + padXZ;
  bucket.count += 1;
}

export function boundsOfBuckets(buckets: Iterable<BucketBoundsLike>): RegionBounds | undefined {
  let bounds: RegionBounds | undefined;
  for (const bucket of buckets) {
    bounds = {
      minX: Math.min(bounds?.minX ?? Infinity, bucket.minX),
      maxX: Math.max(bounds?.maxX ?? -Infinity, bucket.maxX),
      minY: Math.min(bounds?.minY ?? Infinity, bucket.minY),
      maxY: Math.max(bounds?.maxY ?? -Infinity, bucket.maxY),
      minZ: Math.min(bounds?.minZ ?? Infinity, bucket.minZ),
      maxZ: Math.max(bounds?.maxZ ?? -Infinity, bucket.maxZ),
    };
  }
  return bounds;
}

function distanceToBounds(bounds: RegionBounds, point: FocusPoint): number {
  const dx = Math.max(bounds.minX - point.x, 0, point.x - bounds.maxX);
  const dz = Math.max(bounds.minZ - point.z, 0, point.z - bounds.maxZ);
  if (point.y === undefined || bounds.minY === undefined || bounds.maxY === undefined) {
    return Math.hypot(dx, dz);
  }
  const dy = Math.max(bounds.minY - point.y, 0, point.y - bounds.maxY);
  return Math.hypot(dx, dy, dz);
}

function farthestInBounds(bounds: RegionBounds, point: FocusPoint): number {
  const dx = Math.max(Math.abs(point.x - bounds.minX), Math.abs(point.x - bounds.maxX));
  const dz = Math.max(Math.abs(point.z - bounds.minZ), Math.abs(point.z - bounds.maxZ));
  if (point.y === undefined || bounds.minY === undefined || bounds.maxY === undefined) {
    return Math.hypot(dx, dz);
  }
  const dy = Math.max(Math.abs(point.y - bounds.minY), Math.abs(point.y - bounds.maxY));
  return Math.hypot(dx, dy, dz);
}

const EXTRA_SWAP_RANGES: readonly (readonly [number, number])[] = [
  [0, 68],
  [90, 106],
  [120, 136],
  [160, 176],
];

/**
 * Detalhe máximo: só a região que cruza uma faixa de troca de LOD, culling de
 * sub-bosque ou raio de sombra precisa ser remontada; as outras ficam iguais.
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
    ...EXTRA_SWAP_RANGES,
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
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  if (before.y === undefined || after.y === undefined) return Math.hypot(dx, dz) >= stepM;
  return Math.hypot(dx, after.y - before.y, dz) >= stepM;
}
