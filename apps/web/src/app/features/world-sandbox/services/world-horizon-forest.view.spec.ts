import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import type { FarImpostorBatch } from './world-far-terrain.model';
import { createHorizonImpostorSystem } from './world-horizon-forest.view';

function fakeBatch(x: number): FarImpostorBatch {
  const matrices = new Float32Array(16);
  matrices[0] = 1;
  matrices[5] = 1;
  matrices[10] = 1;
  matrices[12] = x;
  matrices[15] = 1;
  return {
    matrices,
    meta: new Float32Array([0, 0, 0.25, 1]),
    chunks: new Float32Array([0, 0, 0, 0]),
    count: 1,
    min: [x - 1, 0, -1],
    max: [x + 1, 10, 1],
  };
}

describe('Horizon impostor shared GPU geometry', () => {
  it('shares quad vertex and index buffers across tiles while keeping instance buffers separate', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const system = createHorizonImpostorSystem(scene);
    const first = system.sync(null, 'a', fakeBatch(10));
    const second = system.sync(null, 'b', fakeBatch(20));
    if (!first || !second) throw new Error('expected impostor meshes');

    const firstPos = first.getVertexBuffer('position')?.getWrapperBuffer();
    const secondPos = second.getVertexBuffer('position')?.getWrapperBuffer();
    const firstUv = first.getVertexBuffer('uv')?.getWrapperBuffer();
    const secondUv = second.getVertexBuffer('uv')?.getWrapperBuffer();
    const firstIdx = first.geometry?.getIndexBuffer();
    const secondIdx = second.geometry?.getIndexBuffer();

    expect(firstPos).toBeDefined();
    expect(firstPos).toBe(secondPos);
    expect(firstUv).toBe(secondUv);
    expect(firstIdx).toBe(secondIdx);
    expect(first.getVertexBuffer('world0')).not.toBe(second.getVertexBuffer('world0'));

    const updated = system.sync(first, 'a', fakeBatch(30));
    expect(updated).toBe(first);

    system.sync(first, 'a', null);
    expect(first.isDisposed()).toBe(true);
    expect(secondPos?.isDisposed).toBe(false);
    expect(secondIdx?.references).toBeGreaterThan(0);

    system.sync(second, 'b', null);
    system.dispose();
    expect(firstPos?.isDisposed).toBe(true);
    expect(firstUv?.isDisposed).toBe(true);
    scene.dispose();
    engine.dispose();
  });
});
