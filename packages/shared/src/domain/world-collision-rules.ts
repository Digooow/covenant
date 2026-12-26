import type { WorldVector3 } from '../schemas/world-sync.schemas';
import type { PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrapPosition, wrappedPlanarDelta } from './world-map-layout';

export const WORLD_COLLISION = {
  HERO_RADIUS_M: 0.3,
  CONTACT_MARGIN_M: 0.05,
  MIN_TRUNK_RADIUS_M: 0.12,
  MAX_UNDERGROUND_M: 0.5,
  MIN_TREE_COLLIDE_HEIGHT_M: 2,
} as const;

export interface SolidCircleObstacle {
  readonly x: number;
  readonly z: number;
  readonly radiusM: number;
}

interface CircleHitInput {
  readonly layout: WorldMapLayout | null;
  readonly from: WorldVector3;
  readonly delta: PlanarPoint;
  readonly segLenSq: number;
  readonly heroRadiusM: number;
}

function planarDelta(
  layout: WorldMapLayout | null,
  from: PlanarPoint,
  to: PlanarPoint,
): PlanarPoint {
  return layout ? wrappedPlanarDelta(layout, from, to) : { x: to.x - from.x, z: to.z - from.z };
}

export function trunkColliderRadiusM(dapM: number, heightM = 10): number {
  if (!Number.isFinite(heightM) || heightM < WORLD_COLLISION.MIN_TREE_COLLIDE_HEIGHT_M) {
    return 0;
  }
  const safeDap = Number.isFinite(dapM) && dapM > 0 ? dapM : 0;
  return Math.max(WORLD_COLLISION.MIN_TRUNK_RADIUS_M, safeDap / 2);
}

function circleHitParameter(input: CircleHitInput, obstacle: SolidCircleObstacle): number | null {
  if (
    !Number.isFinite(obstacle.x) ||
    !Number.isFinite(obstacle.z) ||
    !Number.isFinite(obstacle.radiusM) ||
    obstacle.radiusM <= 0
  ) {
    return null;
  }

  const combinedRadius = obstacle.radiusM + input.heroRadiusM;
  const toCenter = planarDelta(input.layout, input.from, obstacle);
  const halfB = input.delta.x * toCenter.x + input.delta.z * toCenter.z;
  const c = toCenter.x * toCenter.x + toCenter.z * toCenter.z - combinedRadius * combinedRadius;

  if (c < 0) {
    return halfB > 0 ? 0 : null;
  }

  const disc = halfB * halfB - input.segLenSq * c;
  if (disc <= 0) {
    return null;
  }

  const tEnter = (halfB - Math.sqrt(disc)) / input.segLenSq;
  return tEnter >= 0 && tEnter < 1 ? tEnter : null;
}

export function resolveSegmentAgainstCircles(
  layout: WorldMapLayout | null,
  from: WorldVector3,
  to: WorldVector3,
  heroRadiusM: number,
  obstacles: readonly SolidCircleObstacle[],
): { readonly position: WorldVector3; readonly blocked: boolean } {
  if (obstacles.length === 0) {
    return { position: to, blocked: false };
  }

  const delta = planarDelta(layout, from, to);
  const segLenSq = delta.x * delta.x + delta.z * delta.z;
  if (segLenSq === 0) {
    return { position: to, blocked: false };
  }

  const input: CircleHitInput = {
    layout,
    from,
    delta,
    segLenSq,
    heroRadiusM: Number.isFinite(heroRadiusM) && heroRadiusM > 0 ? heroRadiusM : 0,
  };

  let earliestT = Number.POSITIVE_INFINITY;
  for (const obstacle of obstacles) {
    const hitT = circleHitParameter(input, obstacle);
    if (hitT !== null && hitT < earliestT) {
      earliestT = hitT;
    }
  }

  if (!Number.isFinite(earliestT)) {
    return { position: to, blocked: false };
  }

  const tStopped = Math.max(0, earliestT - WORLD_COLLISION.CONTACT_MARGIN_M / Math.sqrt(segLenSq));
  const stopped: WorldVector3 = {
    x: from.x + delta.x * tStopped,
    y: from.y + (to.y - from.y) * tStopped,
    z: from.z + delta.z * tStopped,
  };
  return {
    position: layout ? wrapPosition(layout, stopped) : stopped,
    blocked: true,
  };
}

export function clampToGroundClearance(
  position: WorldVector3,
  groundHeightM: number,
  freeFlight = false,
): { readonly position: WorldVector3; readonly corrected: boolean } {
  if (freeFlight || !Number.isFinite(groundHeightM)) {
    return { position, corrected: false };
  }
  if (position.y < groundHeightM - WORLD_COLLISION.MAX_UNDERGROUND_M) {
    return {
      position: { x: position.x, y: groundHeightM, z: position.z },
      corrected: true,
    };
  }
  return { position, corrected: false };
}
