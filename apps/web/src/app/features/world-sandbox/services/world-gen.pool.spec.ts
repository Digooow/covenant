import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import { collectFarTileOpenCells } from './world-far-terrain.model';
import {
  buildWorldGenErrorResponse,
  collectTransferableBuffers,
  type WorldGenRequest,
} from './world-gen.protocol';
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
    queueMicrotask(() => this.emit('message', { data: response }));
  }

  protected emit(type: string, event: unknown): void {
    if (this.terminated) return;
    for (const cb of this.listeners.get(type) ?? []) cb(event);
  }

  terminate(): void {
    this.terminated = true;
  }
}

/** Worker que sobrevive a falhas: devolve a resposta de erro tipada em vez de cair. */
class FailingWorker extends FakeWorker {
  override postMessage(request: WorldGenRequest): void {
    const response = buildWorldGenErrorResponse(request, new Error('boom'), performance.now());
    queueMicrotask(() => this.emit('message', { data: response }));
  }
}

/** Worker que nunca responde; o teste dispara o evento de erro (worker morto) na mão. */
class CrashingWorker extends FakeWorker {
  override postMessage(): void {
    return undefined;
  }

  crash(): void {
    this.emit('error', { message: 'boom' });
  }
}

describe('World generation worker pool', () => {
  it('scales worker count up to 12 on large PCs while keeping headroom for main thread and GPU', () => {
    expect(resolveWorldGenWorkerCount(1)).toBe(1);
    expect(resolveWorldGenWorkerCount(2)).toBe(1);
    expect(resolveWorldGenWorkerCount(4)).toBe(3);
    expect(resolveWorldGenWorkerCount(8)).toBe(6);
    expect(resolveWorldGenWorkerCount(10)).toBe(6);
    expect(resolveWorldGenWorkerCount(12)).toBe(8);
    expect(resolveWorldGenWorkerCount(16)).toBe(12);
    expect(resolveWorldGenWorkerCount(32)).toBe(12);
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
    expect(pool.workerCount?.()).toBe(2);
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

  it('cancels thousands of queued jobs and keeps only the live ones counted', () => {
    const worker = new FakeWorker();
    const pool = createWorldGenPool(() => worker as unknown as Worker, 1);
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 0, () => undefined);
    const cancels = Array.from({ length: 3000 }, (_, cx) =>
      pool.enqueueChunk(
        DEFAULT_WORLD_MAP_ID,
        { cx: cx + 1, cz: 0 },
        10 + (cx % 7),
        () => undefined,
      ),
    );
    const done: number[] = [];
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: -2, cz: 0 }, 50, () => done.push(-2));
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: -1, cz: 0 }, 5, () => done.push(-1));
    expect(pool.queuedJobs()).toBe(3002);
    for (const cancel of cancels) cancel();
    expect(pool.queuedJobs()).toBe(2);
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

  it('reports a generator error to the failure handler and keeps the worker alive', async () => {
    const workers: FailingWorker[] = [];
    const pool = createWorldGenPool(() => {
      const w = new FailingWorker();
      workers.push(w);
      return w as unknown as Worker;
    }, 1);
    const onDone = vi.fn();
    const onFailure = vi.fn();

    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 1, onDone, onFailure);

    await vi.waitFor(() => expect(onFailure).toHaveBeenCalledWith('boom'));
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(workers[0]?.terminated).toBe(false);
    expect(pool.isActive()).toBe(true);
    pool.dispose();
  });

  it('fails the job once retries are exhausted and fails the whole queue when every worker died', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const workers: CrashingWorker[] = [];
    const pool = createWorldGenPool(() => {
      const w = new CrashingWorker();
      workers.push(w);
      return w as unknown as Worker;
    }, 2);
    const running = vi.fn();
    const queuedA = vi.fn();
    const queuedB = vi.fn();
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 1, () => undefined, running);
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 1, cz: 0 }, 2, () => undefined, queuedA);
    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 2, cz: 0 }, 3, () => undefined, queuedB);

    workers[0]?.crash();
    expect(running).not.toHaveBeenCalled();
    workers[1]?.crash();

    expect(pool.isActive()).toBe(false);
    expect(pool.queuedJobs()).toBe(0);
    expect(running).toHaveBeenCalledTimes(1);
    expect(queuedA).toHaveBeenCalledTimes(1);
    expect(queuedB).toHaveBeenCalledTimes(1);
    pool.dispose();
    vi.restoreAllMocks();
  });

  it('fails a job enqueued after every worker is gone instead of leaving it queued forever', async () => {
    const pool = createWorldGenPool(() => null, 2);
    const onFailure = vi.fn();
    const cancelled = vi.fn();

    const tile = { tx: 0, tz: 0 };
    pool.enqueueGrassTile(
      DEFAULT_WORLD_MAP_ID,
      tile,
      'lite',
      'near',
      1,
      () => undefined,
      onFailure,
    );
    const key = { cx: 0, cz: 0 };
    const cancel = pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, key, 1, () => undefined, cancelled);
    cancel();

    expect(onFailure).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1));
    expect(cancelled).not.toHaveBeenCalled();
    expect(pool.queuedJobs()).toBe(0);
  });

  it('orders jobs by priority with FIFO tie-breaking in the binary min-heap (MEL-92)', async () => {
    const order: number[] = [];
    const pending: Array<() => void> = [];
    const pool = createWorldGenPool(() => {
      const w = new FakeWorker();
      w.postMessage = (request) => {
        order.push(request.id);
        pending.push(() => {
          const response = {
            id: request.id,
            kind: 'error' as const,
            durationMs: 1,
            message: 'ok',
          };
          (w as unknown as { emit: (t: string, e: unknown) => void }).emit('message', {
            data: response,
          });
        });
      };
      return w as unknown as Worker;
    }, 1);

    pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: 0, cz: 0 }, 100, () => undefined);
    const items = [
      [50, 1],
      [10, 2],
      [30, 3],
      [10, 4],
      [20, 5],
      [5, 6],
      [10, 7],
      [1, 8],
    ] as const;
    for (const [priority, cx] of items) {
      pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx, cz: 0 }, priority, () => undefined);
    }
    while (pending.length > 0) pending.shift()?.();
    await vi.waitFor(() => expect(order).toHaveLength(9));
    // Primeiro job (id=1) entrou direto no worker; os 8 seguintes saem em ordem de prioridade + id.
    expect(order).toEqual([1, 9, 7, 3, 5, 8, 6, 4, 2]);
    pool.dispose();
  });

  it('limits concurrent workers in economy mode and expands immediately in burst mode (MEL-92)', () => {
    const dispatched: number[] = [];
    const callbacks: Array<() => void> = [];
    const pool = createWorldGenPool(() => {
      const w = new FakeWorker();
      w.postMessage = (request) => {
        dispatched.push(request.id);
        callbacks.push(() => {
          (w as unknown as { emit: (t: string, e: unknown) => void }).emit('message', {
            data: { id: request.id, kind: 'error', durationMs: 1, message: 'done' },
          });
        });
      };
      return w as unknown as Worker;
    }, 6);

    pool.setMaxActiveWorkers?.(2);
    for (let i = 0; i < 6; i += 1) {
      pool.enqueueChunk(DEFAULT_WORLD_MAP_ID, { cx: i, cz: 0 }, i, () => undefined);
    }
    expect(dispatched).toHaveLength(2);
    expect(pool.queuedJobs()).toBe(4);

    pool.setMaxActiveWorkers?.(6);
    expect(dispatched).toHaveLength(6);
    expect(pool.queuedJobs()).toBe(0);
    while (callbacks.length > 0) callbacks.shift()?.();
    pool.dispose();
  });
});
