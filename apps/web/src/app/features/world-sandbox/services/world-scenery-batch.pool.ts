import type { WorldGenWorkerStat } from './world-gen.protocol';
import type { RawRegionBatchResult, SceneryCatalogSnapshot } from './world-scenery-batch.model';
import type {
  SceneryBatchWorkerMessage,
  SceneryBatchWorkerResponse,
} from './world-scenery-batch.worker';
import type { FocusPoint } from './world-scenery-focus';
import type { PackedScenery } from './world-scenery-pack.model';
import { WorkerBusyWindow } from './world-worker-metrics.util';

const MAX_BATCH_WORKERS = 2;
const MEDIUM_BATCH_CORES = 8;
const FAR_REGION_CHUNK_SPAN = 4;
const NEAR_TO_FAR_SPAN_RATIO = 2;
const SHARD_PRIME_X = 73_856_093;
const SHARD_PRIME_Z = 19_349_663;

function shardHash(fx: number, fz: number, slotCount: number): number {
  return slotCount <= 1
    ? 0
    : Math.abs(Math.imul(fx, SHARD_PRIME_X) ^ Math.imul(fz, SHARD_PRIME_Z)) % slotCount;
}

function shardIndexForChunkId(id: string, slotCount: number): number | null {
  if (slotCount <= 1) return slotCount === 1 ? 0 : null;
  const colon = id.indexOf(':');
  const cx = colon > 0 ? Number(id.slice(0, colon)) : Number.NaN;
  const cz = colon > 0 ? Number(id.slice(colon + 1)) : Number.NaN;
  if (!Number.isFinite(cx) || !Number.isFinite(cz)) return null;
  return shardHash(
    Math.floor(cx / FAR_REGION_CHUNK_SPAN),
    Math.floor(cz / FAR_REGION_CHUNK_SPAN),
    slotCount,
  );
}

function shardIndexForRegionKey(regionKey: string, slotCount: number): number | null {
  if (slotCount <= 1) return slotCount === 1 ? 0 : null;
  const [kind, xStr, zStr, extra] = regionKey.split(':');
  const rx = extra === undefined ? Number(xStr) : Number.NaN;
  const rz = extra === undefined ? Number(zStr) : Number.NaN;
  if (!Number.isFinite(rx) || !Number.isFinite(rz)) return null;
  if (kind === 'n') {
    const r = NEAR_TO_FAR_SPAN_RATIO;
    return shardHash(Math.floor(rx / r), Math.floor(rz / r), slotCount);
  }
  return kind === 'f' ? shardHash(rx, rz, slotCount) : null;
}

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
  readonly shardIndex: number;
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
  nextJobId: number;
  disposed: boolean;
}

export function resolveSceneryBatchWorkerCount(cores?: number | null): number {
  const available = cores ?? globalThis.navigator?.hardwareConcurrency ?? 2;
  if (!Number.isFinite(available) || available < MEDIUM_BATCH_CORES) return 1;
  return MAX_BATCH_WORKERS;
}

const defaultBatchWorkerFactory: SceneryBatchWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-scenery-batch.worker', import.meta.url), { type: 'module' })
    : null;

function broadcast(state: BatchPoolState, msg: SceneryBatchWorkerMessage): void {
  for (const slot of state.slots) slot.worker.postMessage(msg);
}

function routeChunkMessage(
  state: BatchPoolState,
  id: string,
  msg: SceneryBatchWorkerMessage,
): void {
  const shard = shardIndexForChunkId(id, state.slots.length);
  if (shard === null) broadcast(state, msg);
  else state.slots[shard]?.worker.postMessage(msg);
}

function insertJobByPriority(queue: BatchJob[], job: BatchJob): void {
  const idx = queue.findIndex((item) => item.priority > job.priority);
  queue.splice(idx < 0 ? queue.length : idx, 0, job);
}

function shiftLiveJobForShard(queue: BatchJob[], shardIndex: number): BatchJob | null {
  for (let i = 0; i < queue.length; i += 1) {
    const candidate = queue[i];
    if (!candidate) continue;
    if (candidate.cancelled) {
      queue.splice(i, 1);
      i -= 1;
      continue;
    }
    if (candidate.shardIndex === shardIndex) return queue.splice(i, 1)[0] ?? null;
  }
  return null;
}

function dispatchBatchJobs(state: BatchPoolState): void {
  if (state.disposed) return;
  for (let i = 0; i < state.slots.length; i += 1) {
    const slot = state.slots[i];
    if (!slot || slot.activeJob) continue;
    const job = shiftLiveJobForShard(state.queue, i);
    if (!job) continue;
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
  const reason = event.message || 'error';
  console.warn(
    `[SceneryBatchPool] Worker ${slot.id} falhou (${reason}); usando fallback síncrono.`,
  );
  const peers = state.slots
    .map((p) => {
      const job = p.activeJob;
      p.activeJob = null;
      return job;
    })
    .filter((job): job is BatchJob => Boolean(job && !job.cancelled && job !== failed));
  const pending = state.queue.splice(0, state.queue.length).filter((j) => !j.cancelled);
  // Com chunks shardeados entre workers, desativar o pool após queda evita perda de chunks.
  disposeBatchPoolState(state);
  if (failed && !failed.cancelled) failed.onFailure(reason);
  for (const job of peers) job.onFailure(reason);
  for (const job of pending) job.onFailure(reason);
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
      routeChunkMessage(state, id, { kind: 'upsertChunk', id, packed });
    },
    removeChunk: (id) => {
      if (state.disposed) return;
      routeChunkMessage(state, id, { kind: 'removeChunk', id });
    },
    requestRegion: (request, priority, onDone, onFailure) => {
      if (state.disposed || state.slots.length === 0) {
        queueMicrotask(() => onFailure('pool de batching indisponível'));
        return;
      }
      const shardIndex = shardIndexForRegionKey(request.regionKey, state.slots.length);
      if (shardIndex === null) {
        queueMicrotask(() => onFailure('chave de região inválida para sharding'));
        return;
      }
      cancelQueuedRegion(state, request.regionKey);
      state.latestVersion.set(request.regionKey, request.version);
      const job: BatchJob = {
        jobId: state.nextJobId,
        shardIndex,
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
