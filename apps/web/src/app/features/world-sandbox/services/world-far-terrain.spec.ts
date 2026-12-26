import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { createWorldFarTerrain } from './world-far-terrain';
import type { WorldViewProfile } from './world-view-profile.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const PROFILE: WorldViewProfile = {
  levels: [
    { tileChunks: 4, cells: 4, radiusTiles: 1 },
    { tileChunks: 16, cells: 4, radiusTiles: 1 },
  ],
};

function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const material = new StandardMaterial('terrain', scene);
  const near = new Set<string>();
  const far = createWorldFarTerrain(scene, layout, material, PROFILE, (cx, cz) =>
    near.has(`${cx}:${cz}`),
  );
  const farMeshes = () => scene.meshes.filter((mesh) => mesh.name.startsWith('world-far'));
  return {
    scene,
    near,
    far,
    farMeshes,
    dispose: () => {
      far.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('World far terrain', () => {
  it('rings the player with coarse tiles that skip the inner level', () => {
    const { far, farMeshes, dispose } = setup();
    far.follow({ cx: 1, cz: 1 });
    expect(far.tileCount()).toBe(18);
    const indicesOf = (name: string) =>
      farMeshes()
        .find((mesh) => mesh.name === name)
        ?.getTotalIndices() ?? 0;
    expect(indicesOf('world-far-16-0:0')).toBeLessThan(indicesOf('world-far-16-1:1'));
    farMeshes().forEach((mesh) => {
      expect(mesh.isPickable).toBe(false);
      expect(mesh.receiveShadows).toBe(false);
    });
    dispose();
  });

  it('rebuilds a tile when a detailed chunk appears inside it', () => {
    const { far, near, farMeshes, dispose } = setup();
    far.follow({ cx: 1, cz: 1 });
    const before = farMeshes().find((mesh) => mesh.name === 'world-far-4-0:0');
    const indicesBefore = before?.getTotalIndices() ?? 0;
    near.add('1:1');
    far.markChunkChanged({ cx: 1, cz: 1 });
    far.follow({ cx: 1, cz: 1 });
    const after = farMeshes().find((mesh) => mesh.name === 'world-far-4-0:0');
    expect(before?.isDisposed()).toBe(true);
    expect(after?.getTotalIndices()).not.toBe(indicesBefore);
    dispose();
  });

  it('reports settled only when no tile waits for a rebuild', () => {
    const { far, dispose } = setup();
    far.follow({ cx: 1, cz: 1 }, false);
    expect(far.isSettled()).toBe(false);
    far.follow({ cx: 1, cz: 1 });
    expect(far.isSettled()).toBe(true);
    far.markChunkChanged({ cx: 1, cz: 1 });
    expect(far.isSettled()).toBe(false);
    far.follow({ cx: 1, cz: 1 });
    expect(far.isSettled()).toBe(true);
    dispose();
  });

  it('moves the rings with the player and releases everything on dispose', () => {
    const { far, farMeshes, dispose } = setup();
    far.follow({ cx: 1, cz: 1 });
    far.follow({ cx: 9, cz: 1 });
    const names = farMeshes().map((mesh) => mesh.name);
    expect(names).not.toContain('world-far-4--1:0');
    expect(names).toContain('world-far-4-3:0');
    far.dispose();
    expect(farMeshes()).toHaveLength(0);
    expect(far.tileCount()).toBe(0);
    dispose();
  });

  it('describes each ring for the perf report: meshes, in camera and shader ready', () => {
    const { far, dispose } = setup();
    far.follow({ cx: 1, cz: 1 });
    expect(far.diagnostics()).toMatch(/^4:\d+\/\d+\/\d+ 16:\d+\/\d+\/\d+$/);
    expect(far.diagnostics().startsWith(`4:${far.tileCount() - 9}/`)).toBe(true);
    dispose();
  });

  it('gives the outermost unmeshed ring an apply within rings.length frames under budget 1', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new StandardMaterial('terrain', scene);
    const far = createWorldFarTerrain(scene, layout, material, PROFILE, () => false, {
      maxAppliesPerFrame: 1,
    });
    const outerMeshCount = () =>
      scene.meshes.filter((mesh) => mesh.name.startsWith('world-far-16-')).length;
    far.follow({ cx: 1, cz: 1 }, false);
    expect(outerMeshCount()).toBe(0);
    for (let frame = 0; frame < PROFILE.levels.length; frame += 1) {
      far.follow({ cx: 1, cz: 1 });
    }
    expect(outerMeshCount()).toBeGreaterThanOrEqual(1);
    far.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('prioritizes unmeshed outer tiles ahead of dirty inner tile rebuilds', () => {
    const smallProfile: WorldViewProfile = {
      levels: [
        { tileChunks: 4, cells: 2, radiusTiles: 1 },
        { tileChunks: 16, cells: 2, radiusTiles: 1 },
      ],
    };
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new StandardMaterial('terrain', scene);
    const far = createWorldFarTerrain(scene, layout, material, smallProfile, () => false, {
      maxAppliesPerFrame: 1,
    });
    far.follow({ cx: 1, cz: 1 }, false);
    while (!far.isSettled()) far.follow({ cx: 1, cz: 1 });
    expect(far.tileCount()).toBe(18);
    // Mark an inner tile dirty (hasMesh: true) and move so outer ring gets unmeshed tiles
    // (FarTerrainRing processes dirty notified tiles FIFO before newly added unmeshed tiles)
    far.markChunkChanged({ cx: 1, cz: 1 });
    far.follow({ cx: 32, cz: 1 }, false);
    const outerUnsettledCount = () =>
      far.unsettledTiles().filter((tile) => tile.tileChunks === 16).length;
    // Andando, os tiles novos contam como cobertos (o anel de fora segue desenhando a área),
    // então o que se mede é o anel de fora andando mesmo com o tile de dentro sujo na fila.
    const unsettledBefore = outerUnsettledCount();
    expect(unsettledBefore).toBeGreaterThan(0);
    for (let frame = 0; frame < smallProfile.levels.length; frame += 1) {
      far.follow({ cx: 32, cz: 1 });
    }
    expect(outerUnsettledCount()).toBeLessThan(unsettledBefore);
    far.dispose();
    scene.dispose();
    engine.dispose();
  });
});
