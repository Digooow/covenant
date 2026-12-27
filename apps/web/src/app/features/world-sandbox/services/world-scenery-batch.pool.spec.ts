import { describe, expect, it, vi } from 'vitest';
import { type SceneryCatalogSnapshot, buildRegionBatchBuffers } from './world-scenery-batch.model';
import { createSceneryBatchPool, resolveSceneryBatchWorkerCount } from './world-scenery-batch.pool';
import type {
  SceneryBatchWorkerMessage,
  SceneryBatchWorkerResponse,
} from './world-scenery-batch.worker';
import { packScenery } from './world-scenery-pack.model';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';

class FakeBatchWorker {
  terminated = false;
  readonly messages: SceneryBatchWorkerMessage[] = [];
  private catalog: SceneryCatalogSnapshot | null = null;
  private readonly chunks = new Map<string, ReturnType<typeof packScenery>>();
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, cb: (event: unknown) => void): void {
    const bucket = this.listeners.get(type) ?? new Set();
    bucket.add(cb);
    this.listeners.set(type, bucket);
  }

  postMessage(msg: SceneryBatchWorkerMessage): void {
    this.messages.push(msg);
    if (msg.kind === 'setCatalog') {
      this.catalog = msg.catalog;
      return;
    }
    if (msg.kind === 'upsertChunk') {
      this.chunks.set(msg.id, msg.packed);
      return;
    }
    if (msg.kind === 'removeChunk') {
      this.chunks.delete(msg.id);
      return;
    }
    const members = msg.chunkIds
      .map((id) => this.chunks.get(id))
      .filter((item): item is ReturnType<typeof packScenery> => Boolean(item));
    const response: SceneryBatchWorkerResponse = this.catalog
      ? {
          kind: 'regionReady',
          jobId: msg.jobId,
          result: buildRegionBatchBuffers({
            regionKey: msg.regionKey,
            version: msg.version,
            near: msg.near,
            focus: msg.focus,
            catalog: this.catalog,
            chunks: members,
          }),
        }
      : {
          kind: 'error',
          jobId: msg.jobId,
          regionKey: msg.regionKey,
          durationMs: 0,
          message: 'missing catalog',
        };
    queueMicrotask(() => {
      if (this.terminated) return;
      for (const cb of this.listeners.get('message') ?? []) cb({ data: response });
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

function simpleCatalog(): SceneryCatalogSnapshot {
  const byKind = {} as Record<SceneryKind, readonly number[]>;
  for (const kind of SCENERY_KINDS) byKind[kind] = [0];
  return {
    kind: 'nature',
    version: 1,
    meioMaxRing: 1,
    fullDetail: false,
    hasShadowProxy: false,
    templates: [{ id: 0, radiusXZ: 1, minY: 0, maxY: 5, heightM: 5, castsShadow: true }],
    byDetail: { perto: byKind, meio: byKind, longe: byKind },
  };
}

describe('world-scenery-batch.pool', () => {
  it('scales worker count to 1 on smaller machines and 2 sharded workers on >=8 cores', () => {
    expect(resolveSceneryBatchWorkerCount(4)).toBe(1);
    expect(resolveSceneryBatchWorkerCount(7)).toBe(1);
    expect(resolveSceneryBatchWorkerCount(8)).toBe(2);
    expect(resolveSceneryBatchWorkerCount(12)).toBe(2);
    expect(resolveSceneryBatchWorkerCount(16)).toBe(2);
  });

  it('shards upsertChunk and routes matching near/far regions to the same owner worker', async () => {
    const spawned: FakeBatchWorker[] = [];
    const pool = createSceneryBatchPool(() => {
      const worker = new FakeBatchWorker();
      spawned.push(worker);
      return worker as unknown as Worker;
    }, 2);
    expect(pool.isActive()).toBe(true);
    expect(pool.workerStats().map((s) => s.id)).toEqual(['sb-1', 'sb-2']);

    pool.setCatalog(simpleCatalog());
    pool.upsertChunk(
      '0:0',
      packScenery([{ kind: 'tree', x: 5, y: 0, z: 5, scale: 1, yawRad: 0, variant: 0 }]),
    );
    const upsertedTo = spawned.filter((worker) =>
      worker.messages.some((msg) => msg.kind === 'upsertChunk'),
    );
    expect(upsertedTo).toHaveLength(1);

    const onFailure = vi.fn();
    const nearResult = await new Promise<number>((resolve) => {
      pool.requestRegion(
        { regionKey: 'n:0:0', version: 1, near: true, focus: { x: 0, z: 0 }, chunkIds: ['0:0'] },
        0,
        (res) => resolve(res.visual[0]?.count ?? 0),
        onFailure,
      );
    });
    const farResult = await new Promise<number>((resolve) => {
      pool.requestRegion(
        { regionKey: 'f:0:0', version: 1, near: false, focus: { x: 0, z: 0 }, chunkIds: ['0:0'] },
        10,
        (res) => resolve(res.visual[0]?.count ?? 0),
        onFailure,
      );
    });
    expect(nearResult).toBe(1);
    expect(farResult).toBe(1);
    expect(onFailure).not.toHaveBeenCalled();

    pool.dispose();
    expect(pool.isActive()).toBe(false);
    expect(spawned.every((w) => w.terminated)).toBe(true);
  });
});
