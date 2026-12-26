import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  WORLD_COLLISION,
  clampToGroundClearance,
  resolveSegmentAgainstCircles,
  trunkColliderRadiusM,
} from './world-collision-rules';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';

const LAYOUT = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const HERO_R = WORLD_COLLISION.HERO_RADIUS_M;
const MARGIN = WORLD_COLLISION.CONTACT_MARGIN_M;

describe('world-collision-rules (colisão determinística no servidor)', () => {
  it('computes trunk radius from DAP and ignores saplings shorter than 2 m', () => {
    expect(trunkColliderRadiusM(0.9, 20)).toBeCloseTo(0.45, 6);
    expect(trunkColliderRadiusM(0.1, 8)).toBe(WORLD_COLLISION.MIN_TRUNK_RADIUS_M);
    expect(trunkColliderRadiusM(0.24, 2)).toBe(WORLD_COLLISION.MIN_TRUNK_RADIUS_M);
    expect(trunkColliderRadiusM(0.8, 1.99)).toBe(0);
    expect(trunkColliderRadiusM(-1, 5)).toBe(WORLD_COLLISION.MIN_TRUNK_RADIUS_M);
  });

  it('blocks a direct hit through a trunk and stops before contact margin', () => {
    const obstacle = { x: 2, z: 0, radiusM: 0.5 };
    const result = resolveSegmentAgainstCircles(
      null,
      { x: 0, y: 1, z: 0 },
      { x: 4, y: 3, z: 0 },
      HERO_R,
      [obstacle],
    );
    expect(result.blocked).toBe(true);
    expect(result.position.x).toBeCloseTo(2 - (0.5 + HERO_R + MARGIN), 6);
    expect(result.position.z).toBeCloseTo(0, 6);
    expect(result.position.y).toBeGreaterThan(1);
    expect(result.position.y).toBeLessThan(3);
  });

  it('allows glancing misses, empty obstacle lists, zero-length segments and zero-radius obstacles', () => {
    const to = { x: 4, y: 0, z: 0 };
    expect(
      resolveSegmentAgainstCircles(null, { x: 0, y: 0, z: 0 }, to, HERO_R, [
        { x: 2, z: 0.5 + HERO_R, radiusM: 0.5 },
        { x: 2, z: 0, radiusM: 0 },
      ]),
    ).toEqual({ position: to, blocked: false });
    expect(resolveSegmentAgainstCircles(null, { x: 0, y: 0, z: 0 }, to, HERO_R, [])).toEqual({
      position: to,
      blocked: false,
    });
    const same = { x: 1, y: 0, z: 1 };
    expect(
      resolveSegmentAgainstCircles(null, same, same, HERO_R, [{ x: 1, z: 1, radiusM: 1 }]),
    ).toEqual({ position: same, blocked: false });
  });

  it('picks the earliest obstacle when multiple obstacles overlap the segment', () => {
    const result = resolveSegmentAgainstCircles(
      null,
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      HERO_R,
      [
        { x: 6, z: 0, radiusM: 0.6 },
        { x: 3, z: 0, radiusM: 0.5 },
        { x: 4, z: 0, radiusM: 0.8 },
      ],
    );
    expect(result.blocked).toBe(true);
    expect(result.position.x).toBeCloseTo(3 - (0.5 + HERO_R + MARGIN), 6);
  });

  it('handles negative coordinates and map wrap seam crossings', () => {
    const neg = resolveSegmentAgainstCircles(
      null,
      { x: -10, y: 0, z: -10 },
      { x: -10, y: 0, z: -20 },
      HERO_R,
      [{ x: -10, z: -15, radiusM: 0.5 }],
    );
    expect(neg.blocked).toBe(true);
    expect(neg.position.z).toBeCloseTo(-15 + (0.5 + HERO_R + MARGIN), 6);

    const period = worldPeriod(LAYOUT);
    const halfX = period.x / 2;
    const wrapped = resolveSegmentAgainstCircles(
      LAYOUT,
      { x: halfX - 1, y: 0, z: 0 },
      { x: -halfX + 1, y: 0, z: 0 },
      HERO_R,
      [{ x: -halfX + 0.5, z: 0, radiusM: 0.5 }],
    );
    expect(wrapped.blocked).toBe(true);
    expect(wrapped.position.x).toBeCloseTo(halfX - 0.35, 6);
  });

  it('stops deeper penetration when starting inside a circle while letting players escape', () => {
    const obstacle = { x: 0, z: 0, radiusM: 1 };
    const deeper = resolveSegmentAgainstCircles(
      null,
      { x: -0.9, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      HERO_R,
      [obstacle],
    );
    expect(deeper).toEqual({ position: { x: -0.9, y: 0, z: 0 }, blocked: true });

    const escape = resolveSegmentAgainstCircles(
      null,
      { x: -0.9, y: 0, z: 0 },
      { x: -3, y: 0, z: 0 },
      HERO_R,
      [obstacle],
    );
    expect(escape).toEqual({ position: { x: -3, y: 0, z: 0 }, blocked: false });
  });

  it('clamps positions far underground to ground height unless free flight is enabled', () => {
    expect(clampToGroundClearance({ x: 1, y: 2.5, z: 3 }, 3)).toEqual({
      position: { x: 1, y: 2.5, z: 3 },
      corrected: false,
    });
    expect(clampToGroundClearance({ x: 1, y: 2.49, z: 3 }, 3)).toEqual({
      position: { x: 1, y: 3, z: 3 },
      corrected: true,
    });
    expect(clampToGroundClearance({ x: 1, y: -50, z: 3 }, 3, true)).toEqual({
      position: { x: 1, y: -50, z: 3 },
      corrected: false,
    });
  });
});
