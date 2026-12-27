import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Effect } from '@babylonjs/core/Materials/effect';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { type RegionObject, type WorldRegionSpec, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { decodeRegionCarpet, planRegionFar } from './world-region-far.model';
import { REGION_SHADER, createRegionFarView } from './world-region-far.view';

const LAYOUT = getWorldMapLayout('atlas');
const REGION: WorldRegionSpec = { id: 'teste', originCx: 0, originCz: 0, chunksX: 1, chunksZ: 1 };
const TREE: RegionObject = {
  id: '0:0:1:1',
  kind: 'tree',
  x: 10,
  y: 0,
  z: 10,
  scale: 1,
  yawRad: 0,
  variant: 0,
};

describe('createRegionFarView', () => {
  it('desenha cada árvore por nível, some com a cortada e limpa tudo no fim', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const plan = planRegionFar({
      header: { ...REGION, mapId: 'atlas', generatorVersion: 1, count: 1 },
      inChunk: () => [TREE],
      byId: () => TREE,
      contains: () => true,
    });
    const carpet = decodeRegionCarpet(LAYOUT, REGION, new ArrayBuffer(9 * 9 * 10));
    const view = createRegionFarView(scene, LAYOUT, REGION, plan, carpet);
    const trees = scene.meshes.filter((mesh) => mesh.name.includes('arvore')) as Mesh[];
    expect(trees).toHaveLength(plan.batches[0]?.entry.levels.length ?? 0);
    expect(trees.every((mesh) => mesh.thinInstanceCount === 1)).toBe(true);
    expect(view.triangles()).toBeGreaterThan(100);
    expect(Effect.ShadersStore[`${REGION_SHADER.TREE}VertexShader`]).not.toContain('__');
    view.setDrawn([{ cx: 0, cz: 0 }]);
    view.setStanding(TREE.id, false);
    view.setStanding('desconhecida', false);
    expect(plan.batches[0]?.meta[3]).toBe(0);
    view.dispose();
    expect(scene.meshes).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });
});
