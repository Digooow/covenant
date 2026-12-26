import type { WorldGenWorkerStat } from './world-gen.protocol';
import type { RawRegionBatchResult, SceneryCatalogSnapshot } from './world-scenery-batch.model';
import type {
  SceneryBatchWorkerMessage,
  SceneryBatchWorkerResponse,
} from './world-scenery-batch.worker';
import type { FocusPoint } from './world-scenery-focus';
import type { PackedScenery } from './world-scenery-pack.model';
import { WorkerBusyWindow } from './world-worker-metrics.util';

const LARGE_PC_MIN_CORES = 8;
const MAX_BATCH_WORKERS = 2;

export interface SceneryBatchJobRequest {
  readonly regionKey: string;
  readonly version: number;
  readonly near: boolean;
  readonly focus: FocusPoint | null;
  readonly chunkIds: readonly string[];
}

export type SceneryBatchWorkerFactory = () => Worker | null;

export interface SceneryBatchPool {
  readonly isActive: () => boolean;
  readonly workerStats: () => readonly WorldGenWorkerStat[];
  readonly setCatalog: (snapshot: SceneryCatalogSnapshot) => void;
  readonly upsertChunk: (id: string, packed: PackedScenery) => void;
  readonly removeChunk: (id: string) => void;
  readonly requestRegion: (
    request: SceneryBatchJobRequest,
    priority: number,
    onDone: (result: RawRegionBatchResult) => void,
    onFailure: (reason: string) => void,
  ) => void;
  readonly cancelRegion: (regionKey: string) => void;
  readonly dispose: () => void;
}

interface BatchJob {
  readonly jobId: number;
  readonly request: SceneryBatchJobRequest;
  readonly priority: number;
  readonly onDone: (result: RawRegionBatchResult) => void;
  readonly onFailure: (reason: string) => void;
  cancelled: boolean;
}

interface BatchWorkerSlot {
  readonly id: string;
  readonly worker: Worker;
  activeJob: BatchJob | null;
  readonly busy: WorkerBusyWindow;
}

interface BatchPoolState {
  readonly slots: BatchWorkerSlot[];
  readonly queue: BatchJob[];
  readonly latestVersion: Map<string, number>;
  catalog: SceneryCatalogSnapshot | null;
  readonly chunks: Map<string, PackedScenery>;
  nextJobId: number;
  disposed: boolean;
}

export function resolveSceneryBatchWorkerCount(cores?: number | null): number {
  const available = cores ?? globalThis.navigator?.hardwareConcurrency ?? 2;
  if (!Number.isFinite(available) || available < LARGE_PC_MIN_CORES) return 1;
  return MAX_BATCH_WORKERS;
}

const defaultBatchWorkerFactory: SceneryBatchWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-scenery-batch.worker', import.meta.url), { type: 'module' })
    : null;

function broadcast(state: BatchPoolState, msg: SceneryBatchWorkerMessage): void {
  for (const slot of state.slots) slot.worker.postMessage(msg);
}

function insertJobByPriority(queue: BatchJob[], job: BatchJob): void {
  let idx = queue.length;
  for (let i = 0; i < queue.length; i += 1) {
    if ((queue[i]?.priority ?? Infinity) > job.priority) {
      idx = i;
      break;
    }
  }
  queue.splice(idx, 0, job);
}

function shiftLiveBatchJob(queue: BatchJob[]): BatchJob | null {
  while (queue.length > 0) {
    const next = queue.shift();
    if (next && !next.cancelled) return next;
  }
  return null;
}

function dispatchBatchJobs(state: BatchPoolState): void {
  if (state.disposed) return;
  for (const slot of state.slots) {
    if (slot.activeJob) continue;
    const job = shiftLiveBatchJob(state.queue);
    if (!job) return;
    slot.activeJob = job;
    const req = job.request;
    slot.worker.postMessage({
      kind: 'buildRegion',
      jobId: job.jobId,
      regionKey: req.regionKey,
      version: req.version,
      near: req.near,
      focus: req.focus,
      chunkIds: req.chunkIds,
    } satisfies SceneryBatchWorkerMessage);
  }
}

function handleBatchMessage(
  state: BatchPoolState,
  slot: BatchWorkerSlot,
  event: MessageEvent<SceneryBatchWorkerResponse>,
): void {
  const job = slot.activeJob;
  slot.activeJob = null;
  const duration =
    event.data.kind === 'regionReady' ? event.data.result.durationMs : event.data.durationMs;
  slot.busy.record(duration, performance.now());
  if (!state.disposed && job && !job.cancelled && job.jobId === event.data.jobId) {
    const latest = state.latestVersion.get(job.request.regionKey);
    if (latest === job.request.version) {
      if (event.data.kind === 'regionReady') job.onDone(event.data.result);
      else job.onFailure(event.data.message);
    }
  }
  dispatchBatchJobs(state);
}

function handleBatchError(state: BatchPoolState, slot: BatchWorkerSlot, event: ErrorEvent): void {
  const failed = slot.activeJob;
  slot.activeJob = null;
  const reason = event.message || 'error';
  console.warn(`[SceneryBatchPool] Worker ${slot.id} falhou (${reason}).`);
  const idx = state.slots.indexOf(slot);
  if (idx >= 0) state.slots.splice(idx, 1);
  slot.worker.terminate();
  if (failed && !failed.cancelled) {
    if (state.slots.length > 0) insertJobByPriority(state.queue, failed);
    else failed.onFailure(reason);
  }
  if (state.slots.length === 0) {
    const rest = state.queue.splice(0, state.queue.length);
    for (const job of rest) if (!job.cancelled) job.onFailure(reason);
    return;
  }
  dispatchBatchJobs(state);
}

function spawnBatchSlots(
  state: BatchPoolState,
  spawnWorker: SceneryBatchWorkerFactory,
  workerCount: number,
): void {
  const count = Math.max(0, Math.min(workerCount, MAX_BATCH_WORKERS));
  for (let i = 0; i < count; i += 1) {
    let worker: Worker | null = null;
    try {
      worker = spawnWorker();
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[SceneryBatchPool] Não foi possível iniciar worker (${reason}).`);
      break;
    }
    if (!worker) break;
    const slot: BatchWorkerSlot = {
      id: `sb-${i + 1}`,
      worker,
      activeJob: null,
      busy: new WorkerBusyWindow(),
    };
    worker.addEventListener('message', (event: MessageEvent<SceneryBatchWorkerResponse>) =>
      handleBatchMessage(state, slot, event),
    );
    worker.addEventListener('error', (event) => handleBatchError(state, slot, event));
    state.slots.push(slot);
  }
}

function cancelQueuedRegion(state: BatchPoolState, regionKey: string): void {
  for (const job of state.queue) {
    if (job.request.regionKey === regionKey) job.cancelled = true;
  }
  for (const slot of state.slots) {
    if (slot.activeJob?.request.regionKey === regionKey) slot.activeJob.cancelled = true;
  }
}

function disposeBatchPoolState(state: BatchPoolState): void {
  state.disposed = true;
  state.queue.length = 0;
  state.chunks.clear();
  state.latestVersion.clear();
  for (const slot of state.slots) {
    slot.activeJob = null;
    slot.worker.terminate();
  }
  state.slots.length = 0;
}

export function createSceneryBatchPool(
  spawnWorker: SceneryBatchWorkerFactory = defaultBatchWorkerFactory,
  workerCount: number = resolveSceneryBatchWorkerCount(),
): SceneryBatchPool {
  const state: BatchPoolState = {
    slots: [],
    queue: [],
    latestVersion: new Map(),
    catalog: null,
    chunks: new Map(),
    nextJobId: 1,
    disposed: false,
  };
  spawnBatchSlots(state, spawnWorker, workerCount);
  return {
    isActive: () => !state.disposed && state.slots.length > 0,
    workerStats: () => {
      const now = performance.now();
      return state.slots.map((slot) => ({ id: slot.id, busyMs: slot.busy.busyMs(now) }));
    },
    setCatalog: (snapshot) => {
      if (state.disposed) return;
      state.catalog = snapshot;
      broadcast(state, { kind: 'setCatalog', catalog: snapshot });
    },
    upsertChunk: (id, packed) => {
      if (state.disposed) return;
      state.chunks.set(id, packed);
      broadcast(state, { kind: 'upsertChunk', id, packed });
    },
    removeChunk: (id) => {
      if (state.disposed) return;
      state.chunks.delete(id);
      broadcast(state, { kind: 'removeChunk', id });
    },
    requestRegion: (request, priority, onDone, onFailure) => {
      if (state.disposed || state.slots.length === 0) {
        queueMicrotask(() => onFailure('pool de batching indisponível'));
        return;
      }
      cancelQueuedRegion(state, request.regionKey);
      state.latestVersion.set(request.regionKey, request.version);
      const job: BatchJob = {
        jobId: state.nextJobId,
        request,
        priority,
        onDone,
        onFailure,
        cancelled: false,
      };
      state.nextJobId += 1;
      insertJobByPriority(state.queue, job);
      dispatchBatchJobs(state);
    },
    cancelRegion: (regionKey) => {
      state.latestVersion.delete(regionKey);
      cancelQueuedRegion(state, regionKey);
    },
    dispose: () => disposeBatchPoolState(state),
  };
}
