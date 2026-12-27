import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { FLOWER_SPECIES } from './world-flower-species.model';
import type { GrassRing, LayerKit, StoredGrassTile } from './world-grass-rings.view';
import { TINT_FLOATS, TRANSFORM_FLOATS } from './world-grass-scatter.model';
import { GRASS_PROFILES } from './world-ground-cover.model';
import { drainSectorPool } from './world-grass-sector-buffers';
import { syncNearSpeciesFlowers } from './world-grass-sectors.view';

function flowerTile(tx: number, tz: number, speciesId = 0): StoredGrassTile {
  const transforms = new Float32Array(TRANSFORM_FLOATS);
  transforms[0] = 1;
  transforms[2] = 1;
  transforms[3] = tx * 4;
  transforms[5] = tz * 4;
  const tints = new Float32Array(TINT_FLOATS);
  tints[0] = 1;
  tints[3] = speciesId;
  const empty = { transforms: new Float32Array(0), tints: new Float32Array(0), count: 0 };
  return {
    ring: {} as GrassRing,
    tile: { tx, tz },
    sectorKey: `${tx},${tz}`,
    scatter: {
      grass: empty,
      turf: empty,
      flowers: { transforms, tints, count: 1 },
      ferns: empty,
      lawnMat: empty,
      clover: empty,
      weeds: empty,
      seedGrass: empty,
      broadleaf: empty,
      shafts: empty,
    },
  };
}

describe('Grass sector flower mesh pooling', () => {
  it('recycles stale flower quadrant meshes via the sector pool and disposes on drain', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const kits: LayerKit[] = FLOWER_SPECIES.map((_, index) => ({
      data: CreateBoxVertexData({ size: 0.5 }),
      material: new StandardMaterial(`flower-kit-${index}`, scene),
      tinted: true,
      topPadM: 1,
    }));
    const ring: GrassRing = {
      name: 'near',
      ringIndex: 0,
      profile: GRASS_PROFILES.lite,
      kits: {},
      speciesFlowerKits: kits,
      innerM: 0,
    };
    const flowerMeshes = new Map<string, Mesh>();
    syncNearSpeciesFlowers(scene, ring, [flowerTile(0, 0, 0)], flowerMeshes);
    const firstMesh = flowerMeshes.get('0,0:0');
    expect(firstMesh).toBeDefined();

    syncNearSpeciesFlowers(scene, ring, [], flowerMeshes);
    expect(flowerMeshes.size).toBe(0);
    expect(firstMesh?.isDisposed()).toBe(false);
    expect(firstMesh?.isEnabled()).toBe(false);

    syncNearSpeciesFlowers(scene, ring, [flowerTile(12, 0, 0)], flowerMeshes);
    expect(flowerMeshes.get('2,0:0')).toBe(firstMesh);
    expect(firstMesh?.isEnabled()).toBe(true);

    syncNearSpeciesFlowers(scene, ring, [], flowerMeshes);
    drainSectorPool(kits);
    expect(firstMesh?.isDisposed()).toBe(true);
    scene.dispose();
    engine.dispose();
  });
});
