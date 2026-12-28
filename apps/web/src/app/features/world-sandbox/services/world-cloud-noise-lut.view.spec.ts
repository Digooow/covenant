import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLOUD_VOLUME_LUT,
  CLOUD_VOLUME_LUT_GLSL,
  PERIODIC_NOISE_2D,
  buildCloudVolumeLutBytes,
  buildPeriodicNoise2DLutBytes,
  createCloudVolumeNoiseLut,
  createPeriodicNoise2DLut,
} from './world-cloud-noise-lut.view';

describe('world-cloud-noise-lut.view', () => {
  const disposables: (() => void)[] = [];
  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  function createScene(): Scene {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    disposables.push(() => {
      scene.dispose();
      engine.dispose();
    });
    return scene;
  }

  it('gera volume 3D periódico 64³ empacado em 512×512 com bordas costuradas', () => {
    const bytes = buildCloudVolumeLutBytes();
    const { SLICE, SLICES_PER_ROW, ATLAS_SIZE } = CLOUD_VOLUME_LUT;
    expect(bytes).toHaveLength(ATLAS_SIZE * ATLAS_SIZE * 4);
    expect(buildCloudVolumeLutBytes()).toBe(bytes);
    const sliceOffset = (z: number, y: number, x: number): number => {
      const tx = (z % SLICES_PER_ROW) * SLICE;
      const ty = Math.floor(z / SLICES_PER_ROW) * SLICE;
      return ((ty + y) * ATLAS_SIZE + tx + x) * 4;
    };
    for (let ch = 0; ch < 4; ch += 1) {
      expect(bytes[sliceOffset(0, 10, 0) + ch]).toBe(bytes[sliceOffset(0, 10, SLICE - 1) + ch]);
      expect(bytes[sliceOffset(0, 0, 10) + ch]).toBe(bytes[sliceOffset(0, SLICE - 1, 10) + ch]);
      expect(bytes[sliceOffset(0, 10, 10) + ch]).toBe(bytes[sliceOffset(SLICE - 1, 10, 10) + ch]);
    }
    expect(CLOUD_VOLUME_LUT_GLSL).toContain('uniform sampler2D cloudNoiseLut;');
    expect(CLOUD_VOLUME_LUT_GLSL).toContain('vec4 sampleCloudLut(vec3 p)');
  });

  it('gera LUT 2D 256×256 reutilizável e configura wrapping/dispose corretos', () => {
    const bytes = buildPeriodicNoise2DLutBytes();
    expect(bytes).toHaveLength(PERIODIC_NOISE_2D.SIZE * PERIODIC_NOISE_2D.SIZE * 4);
    expect(buildPeriodicNoise2DLutBytes()).toBe(bytes);
    let minR = 255;
    let maxR = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      const r = bytes[i] ?? 0;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
    expect(maxR - minR).toBeGreaterThan(200);
    const scene = createScene();
    const volTex = createCloudVolumeNoiseLut(scene);
    const lut2d = createPeriodicNoise2DLut(scene);
    expect(volTex.wrapU).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(volTex.wrapV).toBe(Texture.CLAMP_ADDRESSMODE);
    expect(lut2d.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
    expect(lut2d.wrapV).toBe(Texture.WRAP_ADDRESSMODE);
    volTex.dispose();
    lut2d.dispose();
  });
});
