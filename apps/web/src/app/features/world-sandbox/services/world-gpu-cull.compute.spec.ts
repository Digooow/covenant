import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { describe, expect, it } from 'vitest';
import {
  WORLD_GPU_CULL_WGSL,
  createWorldGpuCuller,
  evaluateSpheresAgainstFrustum,
  supportsWebGpuCompute,
} from './world-gpu-cull.compute';

function makeFrontPlanes(): Float32Array {
  // 6 planos cobrindo o cubo [-50, 50]^3 com normais para dentro.
  return new Float32Array([
    1, 0, 0, 50, -1, 0, 0, 50, 0, 1, 0, 50, 0, -1, 0, 50, 0, 0, 1, 50, 0, 0, -1, 50,
  ]);
}

describe('world-gpu-cull.compute', () => {
  it('culls spheres outside frustum planes and beyond max distance', () => {
    const spheres = new Float32Array([0, 0, 0, 2, 51.5, 0, 0, 2, 60, 0, 0, 2, 0, 0, 40, 1]);
    const out = new Uint32Array(4);
    const visible = evaluateSpheresAgainstFrustum(
      spheres,
      makeFrontPlanes(),
      { x: 0, y: 0, z: 0, maxDistSq: 35 * 35 },
      out,
    );
    expect(visible).toBe(1);
    expect(Array.from(out)).toEqual([1, 0, 0, 0]);
  });

  it('disables compute culling cleanly on NullEngine/WebGL2 fallback', () => {
    const engine = new NullEngine();
    expect(WORLD_GPU_CULL_WGSL).toContain('@compute @workgroup_size(64)');
    expect(supportsWebGpuCompute(engine)).toBe(false);
    expect(createWorldGpuCuller(engine, 128)).toBeNull();
    engine.dispose();
  });
});
