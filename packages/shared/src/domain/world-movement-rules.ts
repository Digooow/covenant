import {
  WORLD_SYNC_LIMITS,
  type WorldMoveIntent,
  type WorldVector3,
} from '../schemas/world-sync.schemas';
import {
  WORLD_COLLISION,
  type SolidCircleObstacle,
  clampToGroundClearance,
  resolveSegmentAgainstCircles,
} from './world-collision-rules';
import { type WorldMapLayout, wrapPosition, wrappedPlanarDelta } from './world-map-layout';

export interface AuthoritativeCollisionContext {
  readonly obstacles?: readonly SolidCircleObstacle[];
  readonly groundHeightM?: number;
  readonly freeFlight?: boolean;
}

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

function applyCollisionChecks(
  layout: WorldMapLayout | null,
  from: WorldVector3,
  candidate: WorldVector3,
  collision?: AuthoritativeCollisionContext,
): { readonly position: WorldVector3; readonly corrected: boolean } {
  if (!collision) {
    return { position: candidate, corrected: false };
  }
  let position = candidate;
  let corrected = false;
  if (!collision.freeFlight && collision.obstacles?.length) {
    const obstacleCheck = resolveSegmentAgainstCircles(
      layout,
      from,
      position,
      WORLD_COLLISION.HERO_RADIUS_M,
      collision.obstacles,
    );
    position = obstacleCheck.position;
    corrected = obstacleCheck.blocked;
  }
  if (typeof collision.groundHeightM === 'number') {
    const groundCheck = clampToGroundClearance(
      position,
      collision.groundHeightM,
      collision.freeFlight,
    );
    position = groundCheck.position;
    corrected = corrected || groundCheck.corrected;
  }
  return { position, corrected };
}

export function resolveAuthoritativeMove(
  anchor: AuthoritativeAnchor | null,
  intent: Pick<WorldMoveIntent, 'seq' | 'position'>,
  nowMs: number,
  layout?: WorldMapLayout | null,
  collision?: AuthoritativeCollisionContext,
): AuthoritativeMoveVerdict {
  const resolvedLayout = layout ?? null;
  const requested = settle(resolvedLayout, intent.position);
  if (!anchor) {
    const ground =
      typeof collision?.groundHeightM === 'number'
        ? clampToGroundClearance(requested, collision.groundHeightM, collision.freeFlight)
        : { position: requested, corrected: false };
    return {
      kind: ground.corrected ? 'corrected' : 'accepted',
      position: ground.position,
    };
  }
  if (intent.seq <= anchor.seq) {
    return { kind: 'stale' };
  }

  const allowed = computeAllowedTravel(nowMs - anchor.serverTimeMs);
  const { x: dx, z: dz } = planarDelta(resolvedLayout, anchor.position, requested);
  const dy = requested.y - anchor.position.y;
  const horizontalDistance = Math.hypot(dx, dz);
  const withinHorizontal = horizontalDistance <= allowed.horizontal;
  const withinVertical = Math.abs(dy) <= allowed.vertical;
  const speedCorrected = !withinHorizontal || !withinVertical;
  const horizontalScale = withinHorizontal ? 1 : allowed.horizontal / horizontalDistance;
  const clamped = speedCorrected
    ? settle(resolvedLayout, {
        x: anchor.position.x + dx * horizontalScale,
        y: anchor.position.y + clamp(dy, -allowed.vertical, allowed.vertical),
        z: anchor.position.z + dz * horizontalScale,
      })
    : requested;
  const collided = applyCollisionChecks(resolvedLayout, anchor.position, clamped, collision);
  const finalPosition = collided.corrected ? settle(resolvedLayout, collided.position) : clamped;
  return {
    kind: speedCorrected || collided.corrected ? 'corrected' : 'accepted',
    position: finalPosition,
  };
}
