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
import {
  type InstanceBatch,
  TINT_FLOATS,
  TRANSFORM_FLOATS,
  writeInstanceMatrix,
} from './world-grass-scatter.model';

function batch(count: number, x = 0): InstanceBatch {
  const transforms = new Float32Array(count * TRANSFORM_FLOATS);
  for (let i = 0; i < count; i += 1) {
    transforms[i * TRANSFORM_FLOATS] = 1;
    transforms[i * TRANSFORM_FLOATS + 2] = 1;
    transforms[i * TRANSFORM_FLOATS + 3] = x + i;
  }
  return { transforms, tints: new Float32Array(count * TINT_FLOATS), count };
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

  it('sends the GPU exactly the expanded matrices and tints while keeping no copy per sector', () => {
    const { scene, kit, dispose } = setup();
    const engine = scene.getEngine();
    const uploads: { readonly floats: number[] }[] = [];
    const snapshot = (data: unknown, byteLength?: number) => {
      const view = data as Float32Array;
      const count = byteLength === undefined ? view.length : byteLength / 4;
      uploads.push({ floats: Array.from(view.subarray(0, count)) });
    };
    const create = engine.createDynamicVertexBuffer.bind(engine);
    vi.spyOn(engine, 'createDynamicVertexBuffer').mockImplementation((data, label) => {
      snapshot(data);
      return create(data, label);
    });
    vi.spyOn(engine, 'updateDynamicVertexBuffer').mockImplementation((_buffer, data, _o, len) =>
      snapshot(data, len),
    );
    const expectedMatrices = (batches: readonly InstanceBatch[]) => {
      const out: number[] = [];
      const matrix = new Float32Array(16);
      for (const item of batches) {
        for (let i = 0; i < item.count; i += 1) {
          writeInstanceMatrix(item.transforms, i, matrix, 0);
          out.push(...matrix);
        }
      }
      return out;
    };
    const tinted = (count: number, x: number) => {
      const item = batch(count, x);
      item.tints.forEach((_, index) => (item.tints[index] = (index % 7) / 7 + x));
      return item;
    };
    const a = acquireSectorMesh(scene, 'world-grass-a', kit);
    const b = acquireSectorMesh(scene, 'world-grass-b', kit);
    const steps: [typeof a, InstanceBatch[]][] = [
      [a, [tinted(3, 1)]],
      [b, [tinted(5, 20), tinted(2, 40)]],
      [a, [tinted(2, 60)]],
      [b, [tinted(400, 80)]],
      [a, [tinted(3, 90)]],
    ];
    for (const [mesh, batches] of steps) {
      uploads.length = 0;
      const total = countInstances(batches);
      fillSectorMesh(mesh, kit, batches, total);
      const [matrices, tints] = uploads;
      expect(matrices?.floats.slice(0, total * 16)).toEqual(expectedMatrices(batches));
      const wanted = batches.flatMap((item) => Array.from(item.tints.subarray(0, item.count * 4)));
      expect(tints?.floats.slice(0, total * 4)).toEqual(wanted);
    }
    const store = (mesh: typeof a) =>
      (mesh as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array } })
        ._thinInstanceDataStorage.matrixData;
    expect(store(a).buffer).toBe(store(b).buffer);
    dispose();
  });
});
