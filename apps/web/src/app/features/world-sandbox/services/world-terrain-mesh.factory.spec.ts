import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import { createTerrainMesh } from './world-terrain-mesh.factory';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('createTerrainMesh', () => {
  it('builds a frozen, unpickable terrain mesh with every splat layer', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new StandardMaterial('terrain', scene);
    const { surface } = buildTerrainSurfaceWithHeightField(layout, { cx: 0, cz: 0 });
    const mesh = createTerrainMesh(scene, 'world-chunk-test', surface, material);
    expect(mesh.material).toBe(material);
    expect(mesh.isPickable).toBe(false);
    expect(mesh.receiveShadows).toBe(false);
    expect(mesh.isWorldMatrixFrozen).toBe(true);
    expect(mesh.getTotalVertices()).toBe(surface.positions.length / 3);
    for (const attribute of TERRAIN_SPLAT_ATTRIBUTES) {
      expect(mesh.isVerticesDataPresent(attribute.name)).toBe(true);
    }
    scene.dispose();
    engine.dispose();
  });
});
