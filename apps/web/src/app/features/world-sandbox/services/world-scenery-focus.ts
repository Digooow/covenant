import {
  type SceneryDetail,
  SCENERY_DISTANCE_M,
  sceneryDetailAt,
  sceneryReachM,
  treeRoll,
} from './world-scenery-detail.model';
import { WORLD_FULL_DETAIL } from './world-full-detail.model';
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
): SceneryDetail {
  if (full) return 'perto';
  if (!focus) return near ? 'meio' : 'longe';
  const distanceM = Math.hypot(placement.x - focus.x, placement.z - focus.z);
  return sceneryDetailAt(distanceM, treeRoll(placement.x, placement.z), meioMaxRing);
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

/** A região tem árvore que pode trocar de versão entre o foco antigo e o novo. */
export function regionNeedsRefocus(
  bounds: RegionBounds | undefined,
  before: FocusPoint,
  after: FocusPoint,
  meioMaxRing: number,
): boolean {
  if (!bounds) return false;
  const reach = sceneryReachM(meioMaxRing) + SCENERY_DISTANCE_M.refocus;
  return distanceToBounds(bounds, before) < reach || distanceToBounds(bounds, after) < reach;
}

export function movedEnough(before: FocusPoint | null, after: FocusPoint): boolean {
  if (!before) return true;
  return Math.hypot(after.x - before.x, after.z - before.z) >= SCENERY_DISTANCE_M.refocus;
}
