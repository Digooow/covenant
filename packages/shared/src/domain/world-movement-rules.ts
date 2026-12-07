import {
  WORLD_SYNC_LIMITS,
  type WorldMoveIntent,
  type WorldVector3,
} from '../schemas/world-sync.schemas';
import { type WorldMapLayout, wrapPosition, wrappedPlanarDelta } from './world-map-layout';

export interface AuthoritativeAnchor {
  readonly seq: number;
  readonly position: WorldVector3;
  readonly serverTimeMs: number;
}

export type AuthoritativeMoveVerdict =
  | { readonly kind: 'accepted'; readonly position: WorldVector3 }
  | { readonly kind: 'corrected'; readonly position: WorldVector3 }
  | { readonly kind: 'stale' };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampToWorldBounds(position: WorldVector3): WorldVector3 {
  const extent = WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M;
  return {
    x: clamp(position.x, -extent, extent),
    y: clamp(
      position.y,
      WORLD_SYNC_LIMITS.WORLD_MIN_ALTITUDE_M,
      WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M,
    ),
    z: clamp(position.z, -extent, extent),
  };
}

export function computeAllowedTravel(elapsedMs: number): {
  readonly horizontal: number;
  readonly vertical: number;
} {
  const windowSec = clamp(elapsedMs, 0, WORLD_SYNC_LIMITS.MAX_STEP_WINDOW_MS) / 1000;
  const epsilon = WORLD_SYNC_LIMITS.POSITION_EPSILON_M;
  return {
    horizontal:
      WORLD_SYNC_LIMITS.MAX_SPRINT_SPEED_MPS *
        WORLD_SYNC_LIMITS.SPEED_TOLERANCE_FACTOR *
        windowSec +
      epsilon,
    vertical: WORLD_SYNC_LIMITS.MAX_VERTICAL_SPEED_MPS * windowSec + epsilon,
  };
}

function settle(layout: WorldMapLayout | null, position: WorldVector3): WorldVector3 {
  const bounded = clampToWorldBounds(position);
  return layout ? wrapPosition(layout, bounded) : bounded;
}

function planarDelta(
  layout: WorldMapLayout | null,
  from: WorldVector3,
  to: WorldVector3,
): { readonly x: number; readonly z: number } {
  return layout ? wrappedPlanarDelta(layout, from, to) : { x: to.x - from.x, z: to.z - from.z };
}

export function resolveAuthoritativeMove(
  anchor: AuthoritativeAnchor | null,
  intent: Pick<WorldMoveIntent, 'seq' | 'position'>,
  nowMs: number,
  layout: WorldMapLayout | null = null,
): AuthoritativeMoveVerdict {
  const requested = settle(layout, intent.position);
  if (!anchor) {
    return { kind: 'accepted', position: requested };
  }
  if (intent.seq <= anchor.seq) {
    return { kind: 'stale' };
  }

  const allowed = computeAllowedTravel(nowMs - anchor.serverTimeMs);
  const { x: dx, z: dz } = planarDelta(layout, anchor.position, requested);
  const dy = requested.y - anchor.position.y;
  const horizontalDistance = Math.hypot(dx, dz);
  const withinHorizontal = horizontalDistance <= allowed.horizontal;
  const withinVertical = Math.abs(dy) <= allowed.vertical;

  if (withinHorizontal && withinVertical) {
    return { kind: 'accepted', position: requested };
  }

  const horizontalScale = withinHorizontal ? 1 : allowed.horizontal / horizontalDistance;
  return {
    kind: 'corrected',
    position: settle(layout, {
      x: anchor.position.x + dx * horizontalScale,
      y: anchor.position.y + clamp(dy, -allowed.vertical, allowed.vertical),
      z: anchor.position.z + dz * horizontalScale,
    }),
  };
}
