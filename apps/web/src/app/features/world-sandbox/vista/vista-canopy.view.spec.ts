import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import type { FarImpostorBatch } from '../services/world-horizon-forest.model';
import { createHorizonImpostorSystem } from '../services/world-horizon-forest.view';
import { createVistaCanopies } from './vista-canopy.view';

function batch(kinds: readonly number[], spanM = 100): FarImpostorBatch {
  const matrices = new Float32Array(kinds.length * 16);
  const meta = new Float32Array(kinds.length * 4);
  kinds.forEach((kind, index) => {
    for (const cell of [0, 5, 10, 15]) matrices[index * 16 + cell] = 1;
    meta[index * 4 + 2] = kind;
  });
  return {
    matrices,
    meta,
    chunks: new Float32Array(kinds.length * 4),
    count: kinds.length,
    min: [0, 0, 0],
    max: [spanM, 10, spanM],
  };
}

const canopyOf = (scene: Scene, id: string) => scene.getMeshByName(`world-vista-${id}-copas`);

describe('árvores 3D do horizonte', () => {
  it('desenha as árvores em 3D e deixa a cobertura no sistema de sempre', () => {
    const scene = new Scene(new NullEngine());
    const cover = createHorizonImpostorSystem(scene);
    const sync = vi.spyOn(cover, 'sync');
    const vista = createVistaCanopies(scene, cover);
    const tile = vista.sync(null, 'a', batch([0.5, 0.25, 0]));
    expect(canopyOf(scene, 'a')?.parent).toBe(tile);
    expect(sync.mock.calls[0]?.[2]?.count).toBe(1);
    const near = canopyOf(scene, 'a')?.getTotalVertices() ?? 0;
    vista.sync(null, 'b', batch([0.5], 5_000));
    expect(canopyOf(scene, 'b')?.getTotalVertices()).toBeLessThan(near);
    vista.dispose();
    scene.dispose();
  });

  it('reaproveita o ladrilho e some com tudo quando ele esvazia', () => {
    const scene = new Scene(new NullEngine());
    const vista = createVistaCanopies(scene, createHorizonImpostorSystem(scene));
    const tile = vista.sync(null, 'a', batch([0.5]));
    expect(vista.sync(tile, 'a', batch([0.5, 0.5]))).toBe(tile);
    vista.setRealCoverage({ cx: 0, cz: 0 }, []);
    expect(vista.sync(tile, 'a', null)).toBeNull();
    expect(canopyOf(scene, 'a')).toBeNull();
    vista.dispose();
    scene.dispose();
  });
});
