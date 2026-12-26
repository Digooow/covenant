import type { WorldGenWorkerStat } from './world-gen.protocol';
import {
  type PhysicsWorkerRequest,
  type PhysicsWorkerResponse,
  type SpatialQueryResult,
  type SpatialSegmentQuery,
  packSolidColliders,
} from './world-physics-worker.protocol';
import type { SolidCollider } from './world-scenery-footprint.model';
import type { ChunkHeightField } from './world-terrain-surface.model';
import { WorkerBusyWindow } from './world-worker-metrics.util';

export type PhysicsWorkerFactory = () => Worker | null;

export interface WorldPhysicsClient {
  readonly isActive: () => boolean;
  readonly syncChunk: (
    id: string,
    heightField: ChunkHeightField,
    colliders: readonly SolidCollider[],
  ) => void;
  readonly removeChunk: (id: string) => void;
  readonly querySpatialBatch: (
    queries: readonly SpatialSegmentQuery[],
  ) => Promise<readonly SpatialQueryResult[]>;
  readonly workerStats: () => readonly WorldGenWorkerStat[];
  readonly dispose: () => void;
}

const defaultPhysicsWorkerFactory: PhysicsWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-physics.worker', import.meta.url), { type: 'module' })
    : null;

interface PendingQuery {
  readonly resolve: (results: readonly SpatialQueryResult[]) => void;
  readonly reject: (reason: Error) => void;
}

function bindPhysicsWorkerEvents(
  spawnWorker: PhysicsWorkerFactory,
  pending: Map<number, PendingQuery>,
  busy: WorkerBusyWindow,
  onFatal: () => void,
): Worker | null {
  let worker: Worker | null = null;
  try {
    worker = spawnWorker();
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[WorldPhysicsClient] Não foi possível iniciar worker (${reason}).`);
    return null;
  }
  if (!worker) return null;
  worker.addEventListener('message', (event: MessageEvent<PhysicsWorkerResponse>) => {
    busy.record(event.data.durationMs, performance.now());
    if (event.data.jobId === undefined) return;
    const item = pending.get(event.data.jobId);
    pending.delete(event.data.jobId);
    if (event.data.kind === 'error') item?.reject(new Error(event.data.message));
    else item?.resolve(event.data.results);
  });
  worker.addEventListener('error', (event) => {
    const reason = event.message || 'error';
    console.warn(`[WorldPhysicsClient] Worker phys-1 falhou (${reason}).`);
    onFatal();
    for (const entry of pending.values()) entry.reject(new Error(reason));
    pending.clear();
  });
  return worker;
}

export function createWorldPhysicsClient(
  spawnWorker: PhysicsWorkerFactory = defaultPhysicsWorkerFactory,
): WorldPhysicsClient {
  let disposed = false;
  let nextJobId = 1;
  const pending = new Map<number, PendingQuery>();
  const busy = new WorkerBusyWindow();
  let worker: Worker | null = null;
  const stopWorker = (): void => {
    worker?.terminate();
    worker = null;
  };
  worker = bindPhysicsWorkerEvents(spawnWorker, pending, busy, stopWorker);
  return {
    isActive: () => !disposed && worker !== null,
    syncChunk: (id, heightField, colliders) => {
      if (disposed || !worker) return;
      const packed = packSolidColliders(colliders);
      const copyHeights = heightField.heights.slice();
      const msg: PhysicsWorkerRequest = {
        kind: 'upsertChunk',
        id,
        heightField: { ...heightField, heights: copyHeights },
        colliders: packed,
      };
      worker.postMessage(msg, { transfer: [copyHeights.buffer, packed.buffer] });
    },
    removeChunk: (id) => {
      if (!disposed && worker) {
        worker.postMessage({ kind: 'removeChunk', id } satisfies PhysicsWorkerRequest);
      }
    },
    querySpatialBatch: (queries) => {
      if (disposed || !worker) return Promise.resolve([]);
      const jobId = nextJobId;
      nextJobId += 1;
      return new Promise((resolve, reject) => {
        pending.set(jobId, { resolve, reject });
        worker?.postMessage({ kind: 'queryBatch', jobId, queries } satisfies PhysicsWorkerRequest);
      });
    },
    workerStats: () => (disposed || !worker ? [] : [{ id: 'phys-1', busyMs: busy.busyMs() }]),
    dispose: () => {
      disposed = true;
      stopWorker();
      for (const entry of pending.values()) entry.reject(new Error('physics worker disposed'));
      pending.clear();
      busy.reset();
    },
  };
}
