import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { getWorldMapLayout, DEFAULT_WORLD_MAP_ID } from '@covenant/shared';
import { createGrassField } from './world-grass-field.view';
import { createSceneReadinessReader } from './world-scene-readiness';
import {
  type ShaderWarmTarget,
  createShaderWarmup,
  hiddenEffectTargets,
} from './world-shader-warmup';

function fakeTarget(ready: () => boolean) {
  const mesh = { isDisposed: () => false, isReady: ready } as unknown as Mesh;
  const release = vi.fn<() => void>();
  const target: ShaderWarmTarget = { mesh, release };
  return { ...target, release };
}

function testScene() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('world shader warmup', () => {
  it('builds the targets once, counts compiled ones and releases each one once', () => {
    let compiled = false;
    const slow = fakeTarget(() => compiled);
    const quick = fakeTarget(() => true);
    const build = vi.fn(() => [slow, quick]);
    const warmup = createShaderWarmup(build);
    expect(warmup.readiness()).toEqual({ done: 1, total: 2 });
    expect(quick.release).toHaveBeenCalledTimes(1);
    expect(slow.release).not.toHaveBeenCalled();
    compiled = true;
    expect(warmup.readiness()).toEqual({ done: 2, total: 2 });
    expect(warmup.readiness()).toEqual({ done: 2, total: 2 });
    expect(build).toHaveBeenCalledTimes(1);
    expect(slow.release).toHaveBeenCalledTimes(1);
  });

  it('releases what is still compiling when the world goes away', () => {
    const slow = fakeTarget(() => false);
    const warmup = createShaderWarmup(() => [slow]);
    warmup.readiness();
    warmup.dispose();
    expect(slow.release).toHaveBeenCalledTimes(1);
  });

  it('adds the warmed effects to what the screen is waiting for', () => {
    const measure = () => ({ textures: { done: 1, total: 1 }, shaders: { done: 2, total: 3 } });
    const warmup = createShaderWarmup(() => [fakeTarget(() => false), fakeTarget(() => true)]);
    const read = createSceneReadinessReader({} as Scene, measure, warmup);
    expect(read().shaders).toEqual({ done: 3, total: 5 });
  });

  it('picks the hidden weather effects, not visible or ordinary meshes', () => {
    const { scene, dispose } = testScene();
    const rain = CreateBox('rain', {}, scene);
    rain.material = new ShaderMaterial('rain', scene, 'default', {});
    rain.isVisible = false;
    const shown = CreateBox('shown', {}, scene);
    shown.material = new ShaderMaterial('shown', scene, 'default', {});
    const plain = CreateBox('plain', {}, scene);
    plain.material = new StandardMaterial('plain', scene);
    plain.isVisible = false;
    expect(hiddenEffectTargets(scene).map((target) => target.mesh.name)).toEqual(['rain']);
    dispose();
  });

  it('gives one hidden grass mesh per kind, back in view and pooled once compiled', () => {
    const { scene, dispose } = testScene();
    const field = createGrassField(scene, getWorldMapLayout(DEFAULT_WORLD_MAP_ID), 'lite');
    const targets = field.warmTargets?.() ?? [];
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((target) => !target.mesh.isVisible && target.mesh.hasThinInstances)).toBe(
      true,
    );
    const [first] = targets;
    first?.release();
    expect(first?.mesh.isVisible).toBe(true);
    expect(first?.mesh.isEnabled()).toBe(false);
    field.dispose();
    dispose();
  });
});
