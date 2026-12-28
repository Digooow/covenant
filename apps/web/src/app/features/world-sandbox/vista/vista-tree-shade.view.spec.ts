import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import type { FarImpostorBatch } from '../services/world-horizon-forest.model';
import { followTreeShade, vistaGrassInputs } from './vista-grass';
import { TREE_SHADE } from './vista-tree-shade.model';
import { treeShadeMapOf } from './vista-tree-shade.view';

function sceneAt(x: number): Scene {
  const scene = new Scene(new NullEngine());
  scene.activeCamera = new FreeCamera('eye', new Vector3(x, 100, 0), scene);
  scene.activeCamera.computeWorldMatrix();
  const sun = new DirectionalLight('world-sun', new Vector3(0, -1, 0), scene);
  sun.intensity = 1;
  return scene;
}

const TREE: FarImpostorBatch = {
  matrices: Float32Array.from([10, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10, 0, 0, 0, 0, 1]),
  meta: new Float32Array([0, 0, 1, 1]),
  chunks: new Float32Array(4),
  count: 1,
  min: [-5, 0, -5],
  max: [5, 10, 5],
};

describe('mapa de sombra na cena', () => {
  it('é um só por cena e só se refaz quando há árvores', () => {
    const scene = sceneAt(0);
    const map = treeShadeMapOf(scene);
    expect(treeShadeMapOf(scene)).toBe(map);
    const update = vi.spyOn(map.texture, 'update');
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(update).not.toHaveBeenCalled();
    map.put({}, TREE);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(update).toHaveBeenCalledTimes(1);
    expect(map.window.x).toBe(-TREE_SHADE.SPAN_M / 2);
    scene.dispose();
  });

  it('parado, não refaz o mapa a cada quadro', () => {
    const scene = sceneAt(0);
    const map = treeShadeMapOf(scene);
    map.put({}, TREE);
    const update = vi.spyOn(map.texture, 'update');
    for (let frame = 0; frame < 5; frame += 1) {
      scene.onBeforeRenderObservable.notifyObservers(scene);
    }
    expect(update).toHaveBeenCalledTimes(1);
    scene.dispose();
  });

  it('a grama lê o mesmo mapa, só com a vista ligada', () => {
    const scene = sceneAt(0);
    const material = { setTexture: vi.fn(), setVector4: vi.fn() };
    followTreeShade(scene, material as never, false);
    expect(material.setTexture).not.toHaveBeenCalled();
    followTreeShade(scene, material as never, true);
    expect(material.setTexture).toHaveBeenCalledWith(
      'vistaShadeMap',
      treeShadeMapOf(scene).texture,
    );
    expect(vistaGrassInputs(false)).toEqual({ uniforms: [], samplers: [] });
    expect(vistaGrassInputs(true).samplers).toEqual(['vistaShadeMap']);
    scene.dispose();
  });
});
