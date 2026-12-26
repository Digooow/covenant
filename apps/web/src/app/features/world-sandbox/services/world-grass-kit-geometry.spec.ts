import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attachKitGeometry, disposeKitGeometry } from './world-grass-kit-geometry';
import type { LayerKit } from './world-grass-rings.view';

function makeTestKit(scene: Scene): LayerKit {
  const material = new ShaderMaterial('test-grass', scene, 'test', {
    attributes: ['position'],
    uniforms: [],
  });
  const data = new VertexData();
  data.positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  data.normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  data.uvs = new Float32Array([0, 0, 1, 0, 0, 1]);
  data.indices = new Uint16Array([0, 1, 2]);
  return {
    data,
    material,
    tinted: false,
    topPadM: 1,
  };
}

describe('world-grass-kit-geometry', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it('shares the same GPU indexBuffer across sector meshes and disposes cleanly', () => {
    const kit = makeTestKit(scene);
    const meshA = new Mesh('sector-a', scene);
    const meshB = new Mesh('sector-b', scene);

    attachKitGeometry(meshA, scene, kit);
    attachKitGeometry(meshB, scene, kit);

    const indexA = meshA.geometry?.getIndexBuffer();
    const indexB = meshB.geometry?.getIndexBuffer();
    expect(indexA).toBeTruthy();
    expect(indexB).toBe(indexA);
    expect(indexA?.references).toBe(3);

    meshA.dispose();
    meshB.dispose();
    expect(indexA?.references).toBe(1);

    disposeKitGeometry([kit]);
    expect(indexA?.references).toBe(0);
    kit.material.dispose();
  });
});
