import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NATURE_KIT_CATALOG, type NatureModel } from '../services/world-nature-kit.catalog';
import { createGpuLightLevels } from './gpu-light-levels.view';

const first = (kind: 'tree' | 'grass'): NatureModel => {
  const [model] = NATURE_KIT_CATALOG[kind];
  if (!model) throw new Error('catálogo vazio');
  return model;
};

describe('createGpuLightLevels', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new FreeCamera('c', Vector3.Zero(), scene);
  });
  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it('árvore ganha cascas leves, cada vez mais leves, montadas uma vez só', () => {
    const light = createGpuLightLevels(scene);
    const shells = light.of(first('tree'));
    const triangles = shells.map((mesh) => mesh.getTotalIndices() / 3);
    expect(triangles.length).toBeGreaterThan(1);
    expect([...triangles].sort((a, b) => b - a)).toEqual(triangles);
    expect(light.of(first('tree'))).toBe(shells);
    expect(shells.every((mesh) => !mesh.isEnabled())).toBe(true);
    light.dispose();
    expect(shells.every((mesh) => mesh.isDisposed())).toBe(true);
  });

  it('capim não tem casca', () => {
    const light = createGpuLightLevels(scene);
    expect(light.of(first('grass'))).toEqual([]);
    light.dispose();
  });
});
