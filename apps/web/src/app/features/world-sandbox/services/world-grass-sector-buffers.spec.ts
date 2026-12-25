import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { LayerKit } from './world-grass-rings.view';
import {
  acquireSectorMesh,
  countInstances,
  drainSectorPool,
  fillSectorMesh,
  releaseSectorMesh,
} from './world-grass-sector-buffers';
import { type InstanceBatch, MATRIX_FLOATS, TINT_FLOATS } from './world-grass-scatter.model';

function batch(count: number, x = 0): InstanceBatch {
  const matrices = new Float32Array(count * MATRIX_FLOATS);
  for (let i = 0; i < count; i += 1) {
    matrices[i * MATRIX_FLOATS] = 1;
    matrices[i * MATRIX_FLOATS + 5] = 1;
    matrices[i * MATRIX_FLOATS + 10] = 1;
    matrices[i * MATRIX_FLOATS + 12] = x + i;
    matrices[i * MATRIX_FLOATS + 15] = 1;
  }
  return { matrices, tints: new Float32Array(count * TINT_FLOATS), count };
}

function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const kit = {
    data: CreateBoxVertexData({ size: 1 }),
    material: new StandardMaterial('kit', scene),
    tinted: true,
    topPadM: 0.5,
  } as unknown as LayerKit;
  return {
    scene,
    kit,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('Grass sector buffers', () => {
  it('rewrites the same buffer while the sector still fits and grows it when it does not', () => {
    const { scene, kit, dispose } = setup();
    const mesh = acquireSectorMesh(scene, 'world-grass-test', kit);
    fillSectorMesh(mesh, kit, [batch(10), batch(10, 50)], 20);
    const first = (mesh as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array } })
      ._thinInstanceDataStorage.matrixData;
    expect(mesh.thinInstanceCount).toBe(20);

    fillSectorMesh(mesh, kit, [batch(15)], 15);
    const second = (mesh as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array } })
      ._thinInstanceDataStorage.matrixData;
    expect(second).toBe(first);
    expect(mesh.thinInstanceCount).toBe(15);

    fillSectorMesh(mesh, kit, [batch(40)], 40);
    expect(mesh.thinInstanceCount).toBe(40);
    expect(countInstances([batch(3), batch(0), batch(4)])).toBe(7);
    dispose();
  });

  it('reserves the full sector up front so tiles arriving one by one reuse the same buffer', () => {
    const { scene, kit, dispose } = setup();
    const mesh = acquireSectorMesh(scene, 'world-grass-test', kit);
    const data = () =>
      (mesh as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array } })
        ._thinInstanceDataStorage.matrixData;
    fillSectorMesh(mesh, kit, [batch(10)], 10, 160);
    const first = data();
    for (let tiles = 2; tiles <= 16; tiles += 1) {
      const batches = Array.from({ length: tiles }, (_, i) => batch(10, i * 20));
      fillSectorMesh(mesh, kit, batches, tiles * 10, 160);
    }
    expect(data()).toBe(first);
    expect(mesh.thinInstanceCount).toBe(160);
    dispose();
  });

  it('hands an emptied sector mesh to the next sector of the same layer and drains on teardown', () => {
    const { scene, kit, dispose } = setup();
    const mesh = acquireSectorMesh(scene, 'world-grass-a', kit);
    releaseSectorMesh(mesh, kit);
    expect(mesh.isEnabled()).toBe(false);

    const reused = acquireSectorMesh(scene, 'world-grass-b', kit);
    expect(reused).toBe(mesh);
    expect(reused.name).toBe('world-grass-b');
    expect(reused.isEnabled()).toBe(true);

    releaseSectorMesh(reused, kit);
    drainSectorPool([kit]);
    expect(reused.isDisposed()).toBe(true);
    dispose();
  });

  it('shares one tuft geometry per layer on the GPU while each sector keeps its own instances', () => {
    const { scene, kit, dispose } = setup();
    const first = acquireSectorMesh(scene, 'world-grass-a', kit);
    const second = acquireSectorMesh(scene, 'world-grass-b', kit);
    fillSectorMesh(first, kit, [batch(4)], 4);
    fillSectorMesh(second, kit, [batch(7, 30)], 7);
    const positions = (mesh: typeof first) => mesh.getVertexBuffer('position')?.getWrapperBuffer();
    expect(positions(first)).toBeDefined();
    expect(positions(first)).toBe(positions(second));
    expect(first.getTotalVertices()).toBe(second.getTotalVertices());
    expect(first.getTotalIndices()).toBe(36);
    expect(first.thinInstanceCount).toBe(4);
    expect(second.thinInstanceCount).toBe(7);
    first.dispose();
    expect(positions(second)?.isDisposed).toBe(false);
    second.dispose();
    drainSectorPool([kit]);
    dispose();
  });
});
