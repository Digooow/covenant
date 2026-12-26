import { describe, expect, it } from 'vitest';
import { WORLD_SYNC_LIMITS, WorldMoveIntentSchema } from '../schemas/world-sync.schemas';
import {
  clampToWorldBounds,
  computeAllowedTravel,
  resolveAuthoritativeMove,
} from './world-movement-rules';
import { WORLD_COLLISION } from './world-collision-rules';

const ORIGIN = { x: 0, y: 0, z: 0 };
const anchor = { seq: 10, position: ORIGIN, serverTimeMs: 1_000 };

describe('world-movement-rules (autoridade de movimento)', () => {
  it('accepts the first intent without anchor and clamps it to world bounds', () => {
    const verdict = resolveAuthoritativeMove(null, { seq: 0, position: { x: 1, y: 0, z: 2 } }, 0);
    expect(verdict).toEqual({ kind: 'accepted', position: { x: 1, y: 0, z: 2 } });
    expect(clampToWorldBounds({ x: 999_999, y: -9_999, z: -999_999 })).toEqual({
      x: WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M,
      y: WORLD_SYNC_LIMITS.WORLD_MIN_ALTITUDE_M,
      z: -WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M,
    });
  });

  it('rejects out-of-order or replayed sequence numbers as stale', () => {
    expect(resolveAuthoritativeMove(anchor, { seq: 10, position: ORIGIN }, 1_100)).toEqual({
      kind: 'stale',
    });
    expect(resolveAuthoritativeMove(anchor, { seq: 3, position: ORIGIN }, 1_100)).toEqual({
      kind: 'stale',
    });
  });

  it('accepts a legitimate super sprint step inside the tolerance window', () => {
    const step = WORLD_SYNC_LIMITS.MAX_SPRINT_SPEED_MPS * 0.1;
    const verdict = resolveAuthoritativeMove(
      anchor,
      { seq: 11, position: { x: step, y: 0, z: 0 } },
      1_100,
    );
    expect(verdict.kind).toBe('accepted');
  });

  it('projects teleports back to the maximum allowed distance', () => {
    const verdict = resolveAuthoritativeMove(
      anchor,
      { seq: 11, position: { x: 50, y: 30, z: 0 } },
      1_100,
    );
    const allowed = computeAllowedTravel(100);
    expect(verdict.kind).toBe('corrected');
    if (verdict.kind !== 'corrected') return;
    expect(verdict.position.x).toBeCloseTo(allowed.horizontal, 5);
    expect(verdict.position.y).toBeCloseTo(allowed.vertical, 5);
    expect(verdict.position.z).toBe(0);
  });

  it('caps the travel budget at the max step window to avoid lag-switch teleports', () => {
    expect(computeAllowedTravel(60_000)).toEqual(
      computeAllowedTravel(WORLD_SYNC_LIMITS.MAX_STEP_WINDOW_MS),
    );
    expect(computeAllowedTravel(-50).horizontal).toBe(WORLD_SYNC_LIMITS.POSITION_EPSILON_M);
  });

  it('validates the move intent and presence event contracts', () => {
    const intent = {
      mapId: 'porto-alvor',
      seq: 1,
      position: ORIGIN,
      velocity: ORIGIN,
      yawRad: 0,
      locomotion: 'walk',
    };
    expect(WorldMoveIntentSchema.safeParse(intent).success).toBe(true);
    expect(WorldMoveIntentSchema.safeParse({ ...intent, mapId: 'Porto Alvor!' }).success).toBe(
      false,
    );
    expect(WorldMoveIntentSchema.safeParse({ ...intent, seq: -1 }).success).toBe(false);
  });

  it('corrects a tampered move crossing a solid trunk back before the trunk', () => {
    const moveAnchor = { seq: 10, position: ORIGIN, serverTimeMs: 0 };
    const verdict = resolveAuthoritativeMove(
      moveAnchor,
      { seq: 11, position: { x: 3, y: 0, z: 0 } },
      1_000,
      null,
      { obstacles: [{ x: 2, z: 0, radiusM: 0.5 }] },
    );
    expect(verdict.kind).toBe('corrected');
    if (verdict.kind !== 'corrected') return;
    expect(verdict.position.x).toBeCloseTo(
      2 - (0.5 + WORLD_COLLISION.HERO_RADIUS_M + WORLD_COLLISION.CONTACT_MARGIN_M),
      6,
    );
  });

  it('lifts underground moves to ground height unless free flight is enabled', () => {
    const moveAnchor = { seq: 10, position: { x: 0, y: 4, z: 0 }, serverTimeMs: 0 };
    const corrected = resolveAuthoritativeMove(
      moveAnchor,
      { seq: 11, position: { x: 0, y: 3.2, z: 0 } },
      1_000,
      null,
      { groundHeightM: 4 },
    );
    expect(corrected).toEqual({ kind: 'corrected', position: { x: 0, y: 4, z: 0 } });

    const flight = resolveAuthoritativeMove(
      moveAnchor,
      { seq: 11, position: { x: 0, y: 3.2, z: 0 } },
      1_000,
      null,
      { groundHeightM: 4, freeFlight: true },
    );
    expect(flight).toEqual({ kind: 'accepted', position: { x: 0, y: 3.2, z: 0 } });
  });
});
