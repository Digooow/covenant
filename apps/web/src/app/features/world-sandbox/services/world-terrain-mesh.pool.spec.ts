import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import { MAX_POOLED_TERRAIN_MESHES, createTerrainMeshPool } from './world-terrain-mesh.pool';
import type { TerrainSurface } from './world-terrain-surface.model';

function makeQuad(yOffset: number): TerrainSurface {
  return {
    positions: new Float32Array([0, yOffset, 0, 10, yOffset, 0, 0, yOffset, 10, 10, yOffset, 10]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
    splat: TERRAIN_SPLAT_ATTRIBUTES.map(() => new Float32Array(16)),
    bounds: { min: [0, yOffset, 0], max: [10, yOffset + 1, 10] },
  };
}

describe('createTerrainMeshPool', () => {
  it('reuses a released mesh with matching vertex/index counts and updates its bounds', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const pool = createTerrainMeshPool(scene, new StandardMaterial('terrain', scene));

    const first = pool.acquire('world-chunk-0:0', makeQuad(2));
    expect(first.receiveShadows).toBe(true);
    expect(first.getTotalIndices()).toBe(6);
    pool.release(first);
    expect(pool.pooledCount()).toBe(1);
    expect(first.isEnabled()).toBe(false);

    const second = pool.acquire('world-chunk-1:0', makeQuad(12));
    expect(second).toBe(first);
    expect(second.name).toBe('world-chunk-1:0');
    expect(second.isEnabled()).toBe(true);
    expect(second.getTotalIndices()).toBe(6);
    expect(second.getBoundingInfo().minimum.y).toBe(12);
    expect(pool.pooledCount()).toBe(0);

    pool.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('caps pooled meshes and disposes all pooled instances on dispose()', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const pool = createTerrainMeshPool(scene, new StandardMaterial('terrain', scene));
    const meshes = Array.from({ length: MAX_POOLED_TERRAIN_MESHES + 2 }, (_, idx) =>
      pool.acquire(`world-chunk-${idx}:0`, makeQuad(0)),
    );
    for (const mesh of meshes) pool.release(mesh);
    expect(pool.pooledCount()).toBe(MAX_POOLED_TERRAIN_MESHES);
    expect(meshes.at(-1)?.isDisposed()).toBe(true);

    pool.dispose();
    expect(pool.pooledCount()).toBe(0);
    expect(meshes[0]?.isDisposed()).toBe(true);
    scene.dispose();
    engine.dispose();
  });
});
