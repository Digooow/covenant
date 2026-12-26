import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import {
  CLOUD_SHADOW,
  type MutableCloudShadowUniform,
  writeCloudShadowUniform,
} from './world-cloud-shadow.model';

describe('world-cloud-shadow model (MEL-71)', () => {
  it('writes z=0 and w=0 for clear sky or night so the shader skips cloud shadows', () => {
    const target = new Vector4(10, 20, 0.8, 0.9);
    const clearResult = writeCloudShadowUniform(target, {
      windX: 5,
      windZ: -3,
      elapsedSec: 120,
      coverage: CLOUD_SHADOW.MIN_COVERAGE,
      sunElevation: 0.5,
    });
    expect(clearResult).toBe(target);
    expect(target.asArray()).toEqual([0, 0, 0, 0]);

    writeCloudShadowUniform(target, {
      windX: 5,
      windZ: -3,
      elapsedSec: 120,
      coverage: 0.7,
      sunElevation: 0,
    });
    expect(target.asArray()).toEqual([0, 0, 0, 0]);

    writeCloudShadowUniform(target, {
      windX: 5,
      windZ: -3,
      elapsedSec: 120,
      coverage: 0.7,
      sunElevation: -0.2,
    });
    expect(target.asArray()).toEqual([0, 0, 0, 0]);
  });

  it('drifts deterministically with wind vector and elapsed time without allocating', () => {
    const a: MutableCloudShadowUniform = { x: 0, y: 0, z: 0, w: 0 };
    const b: MutableCloudShadowUniform = { x: 0, y: 0, z: 0, w: 0 };
    const params = {
      windX: 6.5,
      windZ: -2.25,
      elapsedSec: 40,
      coverage: 0.65,
      sunElevation: CLOUD_SHADOW.FULL_SUN_ELEVATION,
    };
    const returned = writeCloudShadowUniform(a, params);
    writeCloudShadowUniform(b, params);
    expect(returned).toBe(a);
    expect(a).toEqual({ x: 260, y: -90, z: 0.65, w: 1 });
    expect(b).toEqual(a);

    writeCloudShadowUniform(a, { ...params, elapsedSec: 41 });
    expect(a.x).toBeCloseTo(266.5, 6);
    expect(a.y).toBeCloseTo(-92.25, 6);
  });

  it('smoothly attenuates shadow strength near the horizon and sanitizes non-finite inputs', () => {
    const target: MutableCloudShadowUniform = { x: 0, y: 0, z: 0, w: 0 };
    writeCloudShadowUniform(target, {
      windX: 1,
      windZ: 0,
      elapsedSec: 10,
      coverage: 1.5,
      sunElevation: CLOUD_SHADOW.FULL_SUN_ELEVATION * 0.5,
    });
    expect(target.z).toBe(1);
    expect(target.w).toBeCloseTo(0.5, 6);

    writeCloudShadowUniform(target, {
      windX: Number.NaN,
      windZ: Number.POSITIVE_INFINITY,
      elapsedSec: Number.NaN,
      coverage: 0.5,
      sunElevation: 0.8,
    });
    expect(target).toEqual({ x: 0, y: 0, z: 0.5, w: 1 });

    writeCloudShadowUniform(target, {
      windX: 2,
      windZ: 2,
      elapsedSec: 10,
      coverage: Number.NaN,
      sunElevation: Number.NaN,
    });
    expect(target).toEqual({ x: 0, y: 0, z: 0, w: 0 });
  });
});
