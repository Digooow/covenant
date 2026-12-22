import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { createSceneReadinessReader, measureSceneReadiness } from './world-scene-readiness';

describe('world scene readiness', () => {
  it('counts textures and the shaders of visible meshes with material', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const box = CreateBox('box', {}, scene);
    box.material = new StandardMaterial('mat', scene);
    CreateBox('no-material', {}, scene);
    new Mesh('empty', scene).material = new StandardMaterial('empty-mat', scene);
    const hidden = CreateBox('hidden', {}, scene);
    hidden.material = box.material;
    hidden.setEnabled(false);

    const readiness = measureSceneReadiness(scene);
    expect(readiness.shaders.total).toBe(1);
    expect(readiness.textures.total).toBe(scene.textures.length);
    scene.dispose();
    engine.dispose();
  });

  it('measures only every few ticks', () => {
    const measure = vi.fn(() => ({
      textures: { done: 1, total: 1 },
      shaders: { done: 1, total: 2 },
    }));
    const read = createSceneReadinessReader({} as Scene, measure);
    for (let tick = 0; tick < 9; tick += 1) read();
    expect(measure).toHaveBeenCalledTimes(2);
    expect(read().shaders).toEqual({ done: 1, total: 2 });
  });
});
