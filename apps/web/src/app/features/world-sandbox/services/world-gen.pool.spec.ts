import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import { collectFarTileOpenCells } from './world-far-terrain.model';
import { collectTransferableBuffers, type WorldGenRequest } from './world-gen.protocol';
import { executeWorldGenRequest } from './world-gen.runner';
import { createWorldGenPool, resolveWorldGenWorkerCount } from './world-gen.pool';

class FakeWorker {
  terminated = false;
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, cb: (event: unknown) => void): void {
    const bucket = this.listeners.get(type) ?? new Set();
    bucket.add(cb);
    this.listeners.set(type, bucket);
  }

  postMessage(request: WorldGenRequest): void {
    const response = executeWorldGenRequest(request);
    queueMicrotask(() => {
      if (this.terminated) return;
      for (const cb of this.listeners.get('message') ?? []) cb({ data: response });
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('World generation worker pool', () => {
  it('caps worker count between 1 and 4 leaving one core for the main thread', () => {
    expect(resolveWorldGenWorkerCount(1)).toBe(1);
    expect(resolveWorldGenWorkerCount(2)).toBe(1);
    expect(resolveWorldGenWorkerCount(4)).toBe(3);
    expect(resolveWorldGenWorkerCount(16)).toBe(4);
  });

  it('produces transferable typed buffers for chunk, farTile and grassTile jobs', () => {
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    const chunkRes = executeWorldGenRequest({
      id: 1,
      kind: 'chunk',
      mapId: layout.mapId,
      key: { cx: 0, cz: 0 },
    });
    expect(chunkRes.kind).toBe('chunk');
    expect(collectTransferableBuffers(chunkRes).length).toBeGreaterThanOrEqual(7);

    const level = { tileChunks: 4, cells: 4, radiusTiles: 1 };
    const mask = collectFarTileOpenCells(level, { cx: 0, cz: 0 }, () => false);
    const farRes = executeWorldGenRequest({
      id: 2,
      kind: 'farTile',
      mapId: layout.mapId,
      level,
      tile: { cx: 0, cz: 0 },
      openMask: mask.openMask,
      openCount: mask.openCount,
    });
    expect(farRes.kind).toBe('farTile');
    expect(collectTransferableBuffers(farRes).length).toBeGreaterThanOrEqual(6);
  });

  it('dispatches prioritized jobs across workers, honors cancellation and terminates on dispose', async () => {
    const workers: FakeWorker[] = [];
    const pool = createWorldGenPool(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w as unknown as Worker;
    }, 2);

    expect(pool.isActive()).toBe(true);
    expect(workers).toHaveLength(2);

    const received: number[] = [];
    const cancelSecond = pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 5, cz: 5 }, 50, () =>
      received.push(2),
    );
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 1, () => received.push(1));
    cancelSecond();

    await vi.waitFor(() => expect(received).toEqual([1]));
    expect(pool.workerStats()).toHaveLength(2);

    pool.dispose();
    expect(pool.isActive()).toBe(false);
    expect(workers.every((w) => w.terminated)).toBe(true);
  });

  it('reports inactive cleanly when Worker API is unavailable', () => {
    const pool = createWorldGenPool(() => null, 2);
    expect(pool.isActive()).toBe(false);
    expect(pool.workerStats()).toEqual([]);
    pool.dispose();
  });

  it('drops cancelled jobs from the queue right away instead of keeping them until a worker frees up', () => {
    const pool = createWorldGenPool(() => new FakeWorker() as unknown as Worker, 1);
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 1, () => undefined);
    const cancels = [1, 2, 3].map((cx) =>
      pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx, cz: 0 }, 10, () => undefined),
    );
    expect(pool.queuedJobs()).toBe(3);

    for (const cancel of cancels) cancel();
    cancels[0]?.();

    expect(pool.queuedJobs()).toBe(0);
    pool.dispose();
  });

  it('stops re-enqueuing a crashing job after maxRetries so remaining workers survive', () => {
    const workers: Array<FakeWorker & { triggerError: () => void }> = [];
    const pool = createWorldGenPool(() => {
      const listeners: Array<(event: unknown) => void> = [];
      const w = new FakeWorker();
      const origAdd = w.addEventListener.bind(w);
      w.addEventListener = (type: string, cb: (event: unknown) => void) => {
        if (type === 'error') listeners.push(cb);
        else origAdd(type, cb);
      };
      w.postMessage = () => undefined;
      const extended = Object.assign(w, {
        triggerError: () => {
          for (const cb of listeners) cb({ message: 'boom' });
        },
      });
      workers.push(extended);
      return extended as unknown as Worker;
    }, 4);

    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 1, () => undefined);
    workers[0]?.triggerError();
    workers[1]?.triggerError();
    workers[2]?.triggerError();

    expect(workers[0]?.terminated).toBe(true);
    expect(workers[1]?.terminated).toBe(true);
    expect(workers[2]?.terminated).toBe(true);
    expect(workers[3]?.terminated).toBe(false);
    expect(pool.isActive()).toBe(true);
    pool.dispose();
  });
});
