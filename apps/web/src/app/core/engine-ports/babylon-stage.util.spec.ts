import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBabylonStageAndCameraAsync,
  createPavilionContactShadow,
  disposeBabylonStage,
  resolveAssetDecoderWorkers,
} from './babylon-stage.util';

describe('createBabylonStageAndCameraAsync', () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('uses WebGPU engine when available and disposes cleanly', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { gpu: {} },
      configurable: true,
    });
    const gpuEngine = new NullEngine();
    const disposeSpy = vi.spyOn(gpuEngine, 'dispose');
    const stage = await createBabylonStageAndCameraAsync({} as HTMLCanvasElement, 'ultra', {
      choice: 'auto',
      createWebGpu: () => Promise.resolve(gpuEngine),
    });
    expect(stage.engine).toBe(gpuEngine);
    disposeBabylonStage(stage.scene, stage.engine);
    expect(stage.scene.isDisposed).toBe(true);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it('never attempts WebGPU when ?motor=webgl2 is forced', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { gpu: {} },
      configurable: true,
    });
    const createWebGpu = vi.fn(() => Promise.resolve(new NullEngine()));
    const canvas = document.createElement('canvas');
    await expect(
      createBabylonStageAndCameraAsync(canvas, 'balanced', {
        choice: 'webgl2',
        createWebGpu,
      }),
    ).rejects.toThrow();
    expect(createWebGpu).not.toHaveBeenCalled();
  });
});

describe('resolveAssetDecoderWorkers', () => {
  it('scales decoder workers by logical core count with safe bounds', () => {
    expect(resolveAssetDecoderWorkers(1)).toBe(1);
    expect(resolveAssetDecoderWorkers(4)).toBe(2);
    expect(resolveAssetDecoderWorkers(8)).toBe(4);
    expect(resolveAssetDecoderWorkers(16)).toBe(6);
    expect(resolveAssetDecoderWorkers(Number.NaN)).toBe(1);
  });
});

describe('createPavilionContactShadow', () => {
  it('registers WGSL shader when running on WebGPU', () => {
    const engine = new NullEngine();
    Object.defineProperty(engine, 'isWebGPU', { value: true, configurable: true });
    const scene = new Scene(engine);
    try {
      const disc = createPavilionContactShadow(scene);
      const mat = disc.material as ShaderMaterial;
      expect(mat.shaderLanguage).toBe(ShaderLanguage.WGSL);
      expect(ShaderStore.ShadersStoreWGSL['covenantPavilionShadowVertexShader']).toContain(
        '@vertex',
      );
      expect(ShaderStore.ShadersStoreWGSL['covenantPavilionShadowFragmentShader']).toContain(
        '@fragment',
      );
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('registers GLSL shader when running on WebGL2', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const disc = createPavilionContactShadow(scene);
      const mat = disc.material as ShaderMaterial;
      expect(mat.shaderLanguage).toBe(ShaderLanguage.GLSL);
      expect(Effect.ShadersStore['covenantPavilionShadowVertexShader']).toContain('gl_Position');
      expect(Effect.ShadersStore['covenantPavilionShadowFragmentShader']).toContain('gl_FragColor');
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});
