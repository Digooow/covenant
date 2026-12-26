import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  WORLD_LONG_RANGE,
  curvatureDropAtDistanceM,
  hasCurvedLineOfSight,
  mutualHorizonDistanceM,
  opticalHorizonDistanceM,
} from './world-long-range';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const flatGround = () => 0;

describe('world-long-range (MEL-61)', () => {
  it('exposes canonical zoom levels and long-range defaults', () => {
    expect(WORLD_LONG_RANGE.OPTICAL_ZOOM_LEVELS).toEqual([1, 2, 4]);
    expect(WORLD_LONG_RANGE.MAX_PROJECTILE_RANGE_M).toBe(1_500);
    expect(WORLD_LONG_RANGE.LOS_SAMPLE_STEP_M).toBe(20);
    expect(WORLD_LONG_RANGE.DEFAULT_PLANET_RADIUS_M).toBe(60_000);
  });

  it('computes curvature drop d² / (2R) and guards invalid inputs', () => {
    expect(curvatureDropAtDistanceM(600)).toBeCloseTo(3, 6);
    expect(curvatureDropAtDistanceM(1_200)).toBeCloseTo(12, 6);
    expect(curvatureDropAtDistanceM(0)).toBe(0);
    expect(curvatureDropAtDistanceM(-100)).toBe(0);
    expect(curvatureDropAtDistanceM(500, 0)).toBe(0);
    expect(curvatureDropAtDistanceM(Number.NaN, 60_000)).toBe(0);
    expect(curvatureDropAtDistanceM(500, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('computes optical and mutual horizon distances accurately', () => {
    const h = 2;
    const expected = Math.sqrt(2 * 60_000 * h + h * h);
    expect(opticalHorizonDistanceM(h)).toBeCloseTo(expected, 6);
    expect(opticalHorizonDistanceM(0)).toBe(0);
    expect(opticalHorizonDistanceM(-5)).toBe(0);
    expect(opticalHorizonDistanceM(10, -1)).toBe(0);
    expect(mutualHorizonDistanceM(h, h)).toBeCloseTo(expected * 2, 6);
    expect(mutualHorizonDistanceM(10, 2)).toBeCloseTo(
      opticalHorizonDistanceM(10) + opticalHorizonDistanceM(2),
      6,
    );
  });

  it('blocks flat-ocean sightlines beyond the mutual horizon and keeps closer ones clear', () => {
    const from = { x: 0, y: 2, z: 0 };
    const visibleTarget = { x: 0, y: 2, z: 800 };
    const hiddenTarget = { x: 0, y: 2, z: 1_200 };

    expect(
      hasCurvedLineOfSight({ layout, from, to: visibleTarget, sampleHeight: flatGround }),
    ).toBe(true);
    expect(hasCurvedLineOfSight({ layout, from, to: hiddenTarget, sampleHeight: flatGround })).toBe(
      false,
    );
  });

  it('detects terrain ridges obstructing the chord and wraps across the map seam', () => {
    const ridge = (x: number, z: number) => (Math.abs(z - 250) < 25 && Math.abs(x) < 10 ? 40 : 0);
    expect(
      hasCurvedLineOfSight({
        layout,
        from: { x: 0, y: 10, z: 0 },
        to: { x: 0, y: 10, z: 500 },
        sampleHeight: ridge,
      }),
    ).toBe(false);
    expect(
      hasCurvedLineOfSight({
        layout,
        from: { x: 0, y: 60, z: 0 },
        to: { x: 0, y: 60, z: 500 },
        sampleHeight: ridge,
      }),
    ).toBe(true);

    const period = worldPeriod(layout);
    const seamFrom = { x: period.x / 2 - 40, y: 5, z: 0 };
    const seamTo = { x: -period.x / 2 + 40, y: 5, z: 0 };
    const seamBlocker = (x: number) => (Math.abs(Math.abs(x) - period.x / 2) < 12 ? 30 : 0);
    expect(
      hasCurvedLineOfSight({ layout, from: seamFrom, to: seamTo, sampleHeight: flatGround }),
    ).toBe(true);
    expect(
      hasCurvedLineOfSight({ layout, from: seamFrom, to: seamTo, sampleHeight: seamBlocker }),
    ).toBe(false);
  });

  it('enforces optional maxRangeM and handles zero-distance or invalid vectors', () => {
    const from = { x: 0, y: 10, z: 0 };
    expect(
      hasCurvedLineOfSight({
        layout,
        from,
        to: { x: 0, y: 10, z: 0 },
        sampleHeight: flatGround,
      }),
    ).toBe(true);
    expect(
      hasCurvedLineOfSight({
        layout,
        from,
        to: { x: 0, y: 10, z: WORLD_LONG_RANGE.MAX_PROJECTILE_RANGE_M + 10 },
        sampleHeight: flatGround,
        maxRangeM: WORLD_LONG_RANGE.MAX_PROJECTILE_RANGE_M,
      }),
    ).toBe(false);
    expect(
      hasCurvedLineOfSight({
        layout,
        from,
        to: { x: Number.NaN, y: 10, z: 100 },
        sampleHeight: flatGround,
      }),
    ).toBe(false);
    expect(
      hasCurvedLineOfSight({
        layout,
        from,
        to: { x: 0, y: 10, z: 100 },
        sampleHeight: flatGround,
        maxRangeM: -1,
      }),
    ).toBe(false);
  });
});
