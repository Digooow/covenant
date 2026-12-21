import type { HardwareTier, WorldMapId } from '@covenant/shared';
import type { FarImpostorBatch } from './world-far-terrain.model';
import type { FarTerrainLevel } from './world-view-profile.model';
import type { TileKey, TileScatter } from './world-grass-scatter.model';
import type { ChunkKey } from './world-hex-chunk.model';
import type { SceneryPlacement } from './world-scenery.model';
import type { ChunkHeightField, TerrainSurface } from './world-terrain-surface.model';
import type { GrassRingName, WorldGenRequest, WorldGenResponse } from './world-gen.protocol';

export interface WorldGenChunkResult {
  readonly surface: TerrainSurface;
  readonly heightField: ChunkHeightField;
  readonly scenery: readonly SceneryPlacement[];
  readonly durationMs: number;
}

export interface WorldGenFarTileResult {
  readonly surface: TerrainSurface | null;
  readonly impostors?: FarImpostorBatch | null;
  readonly durationMs: number;
}

export interface WorldGenGrassTileResult {
  readonly scatter: TileScatter;
  readonly durationMs: number;
}

export interface WorldGenWorkerStat {
  readonly id: string;
  readonly busyMs: number;
}

export type WorldGenWorkerFactory = () => Worker | null;

export interface WorldGenPool {
  readonly isActive: () => boolean;
  readonly workerStats: () => readonly WorldGenWorkerStat[];
  /** Jobs esperando um worker livre (os cancelados saem da fila na hora). */
  readonly queuedJobs: () => number;
  readonly enqueueChunk: (
    mapId: WorldMapId,
    key: ChunkKey,
    priority: number,
    onDone: (result: WorldGenChunkResult) => void,
  ) => () => void;
  readonly enqueueFarTile: (
    mapId: WorldMapId,
    level: FarTerrainLevel,
    tile: ChunkKey,
    mask: { readonly openMask: Uint8Array; readonly openCount: number },
    priority: number,
    onDone: (result: WorldGenFarTileResult) => void,
  ) => () => void;
  readonly enqueueGrassTile: (
    mapId: WorldMapId,
    tile: TileKey,
    tier: HardwareTier,
    ring: GrassRingName,
    priority: number,
    onDone: (result: WorldGenGrassTileResult) => void,
  ) => () => void;
  readonly dispose: () => void;
}

const MAX_WORKERS = 4;
const BUSY_WINDOW_MS = 1_000;
const MAX_RECENT_WORK_SAMPLES = 64;
const MAX_JOB_RETRIES = 2;

interface QueuedJob {
  readonly id: number;
  readonly request: WorldGenRequest;
  readonly priority: number;
  readonly onResponse: (response: WorldGenResponse) => void;
  cancelled: boolean;
  retries: number;
}

interface WorkerSlot {
  readonly id: string;
  readonly worker: Worker;
  activeJob: QueuedJob | null;
  readonly recentWork: { readonly atMs: number; readonly durationMs: number }[];
}

export function resolveWorldGenWorkerCount(cores?: number | null): number {
  const available = cores ?? globalThis.navigator?.hardwareConcurrency ?? 2;
  if (!Number.isFinite(available) || available <= 1) return 1;
  return Math.max(1, Math.min(Math.floor(available) - 1, MAX_WORKERS));
}

const defaultWorldGenWorkerFactory: WorldGenWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-gen.worker', import.meta.url), { type: 'module' })
    : null;

function pruneWorkSamples(slot: WorkerSlot, nowMs: number): number {
  const cutoff = nowMs - BUSY_WINDOW_MS;
  while (slot.recentWork.length > 0 && (slot.recentWork[0]?.atMs ?? nowMs) < cutoff) {
    slot.recentWork.shift();
  }
  let total = 0;
  for (const sample of slot.recentWork) total += sample.durationMs;
  return Number(total.toFixed(1));
}

function insertByPriority(queue: QueuedJob[], job: QueuedJob): void {
  let idx = queue.length;
  while (idx > 0 && (queue[idx - 1]?.priority ?? 0) > job.priority) {
    idx -= 1;
  }
  queue.splice(idx, 0, job);
}

function spawnWorkerSlots(
  spawnWorker: WorldGenWorkerFactory,
  workerCount: number,
  onMessage: (slot: WorkerSlot, event: MessageEvent<WorldGenResponse>) => void,
  onError: (slot: WorkerSlot, event: ErrorEvent) => void,
): WorkerSlot[] {
  const slots: WorkerSlot[] = [];
  const count = Math.max(1, Math.min(workerCount, MAX_WORKERS));
  for (let i = 0; i < count; i += 1) {
    let worker: Worker | null = null;
    try {
      worker = spawnWorker();
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldGenPool] Não foi possível iniciar worker (${reason}).`);
      break;
    }
    if (!worker) break;
    const slot: WorkerSlot = { id: `w-${i + 1}`, worker, activeJob: null, recentWork: [] };
    worker.addEventListener('message', (event: MessageEvent<WorldGenResponse>) =>
      onMessage(slot, event),
    );
    worker.addEventListener('error', (event) => onError(slot, event));
    slots.push(slot);
  }
  return slots;
}

interface PoolHandleState {
  readonly slots: WorkerSlot[];
  readonly queue: QueuedJob[];
  nextId: number;
  disposed: boolean;
  readonly dispatch: () => void;
}

function enqueuePoolJob(
  state: PoolHandleState,
  request: WorldGenRequest,
  priority: number,
  onResponse: (response: WorldGenResponse) => void,
): () => void {
  const job: QueuedJob = {
    id: request.id,
    request,
    priority,
    onResponse,
    cancelled: false,
    retries: 0,
  };
  insertByPriority(state.queue, job);
  state.dispatch();
  return () => {
    job.cancelled = true;
    const queuedAt = state.queue.indexOf(job);
    if (queuedAt >= 0) state.queue.splice(queuedAt, 1);
  };
}

function disposePoolState(state: PoolHandleState): void {
  state.disposed = true;
  state.queue.length = 0;
  for (const slot of state.slots) {
    slot.activeJob = null;
    slot.worker.terminate();
  }
  state.slots.length = 0;
}

function buildPoolHandle(state: PoolHandleState): WorldGenPool {
  const nextJobId = (): number => {
    const id = state.nextId;
    state.nextId += 1;
    return id;
  };
  return {
    isActive: () => !state.disposed && state.slots.length > 0,
    workerStats: () => {
      const now = performance.now();
      return state.slots.map((slot) => ({ id: slot.id, busyMs: pruneWorkSamples(slot, now) }));
    },
    queuedJobs: () => state.queue.length,
    enqueueChunk: (mapId, key, priority, onDone) =>
      enqueuePoolJob(state, { id: nextJobId(), kind: 'chunk', mapId, key }, priority, (res) => {
        if (res.kind === 'chunk') {
          onDone({
            surface: res.surface,
            heightField: res.heightField,
            scenery: res.scenery,
            durationMs: res.durationMs,
          });
        }
      }),
    enqueueFarTile: (mapId, level, tile, mask, priority, onDone) =>
      enqueuePoolJob(
        state,
        {
          id: nextJobId(),
          kind: 'farTile',
          mapId,
          level,
          tile,
          openMask: mask.openMask,
          openCount: mask.openCount,
        },
        priority,
        (res) => {
          if (res.kind === 'farTile') {
            onDone({ surface: res.surface, impostors: res.impostors, durationMs: res.durationMs });
          }
        },
      ),
    enqueueGrassTile: (mapId, tile, tier, ring, priority, onDone) =>
      enqueuePoolJob(
        state,
        { id: nextJobId(), kind: 'grassTile', mapId, tile, tier, ring },
        priority,
        (res) => {
          if (res.kind === 'grassTile') {
            onDone({ scatter: res.scatter, durationMs: res.durationMs });
          }
        },
      ),
    dispose: () => disposePoolState(state),
  };
}

export function createWorldGenPool(
  spawnWorker: WorldGenWorkerFactory = defaultWorldGenWorkerFactory,
  workerCount: number = resolveWorldGenWorkerCount(),
): WorldGenPool {
  const state = {
    slots: [] as WorkerSlot[],
    queue: [] as QueuedJob[],
    nextId: 1,
    disposed: false,
    dispatch: (): void => {
      if (state.disposed) return;
      for (const slot of state.slots) {
        if (slot.activeJob) continue;
        let next = state.queue.shift();
        while (next?.cancelled) next = state.queue.shift();
        if (!next) return;
        slot.activeJob = next;
        const transfer =
          next.request.kind === 'farTile' ? [next.request.openMask.buffer] : undefined;
        slot.worker.postMessage(next.request, transfer ? { transfer } : undefined);
      }
    },
  };
  state.slots.push(
    ...spawnWorkerSlots(
      spawnWorker,
      workerCount,
      (slot, event) => {
        const job = slot.activeJob;
        slot.activeJob = null;
        if (slot.recentWork.length >= MAX_RECENT_WORK_SAMPLES) slot.recentWork.shift();
        slot.recentWork.push({ atMs: performance.now(), durationMs: event.data.durationMs });
        if (!state.disposed && job && !job.cancelled && job.id === event.data.id) {
          job.onResponse(event.data);
        }
        state.dispatch();
      },
      (slot, event) => {
        const failedJob = slot.activeJob;
        slot.activeJob = null;
        console.warn(`[WorldGenPool] Worker ${slot.id} falhou (${event.message || 'error'}).`);
        const slotIdx = state.slots.indexOf(slot);
        if (slotIdx >= 0) state.slots.splice(slotIdx, 1);
        slot.worker.terminate();
        if (
          failedJob &&
          !failedJob.cancelled &&
          state.slots.length > 0 &&
          failedJob.retries < MAX_JOB_RETRIES
        ) {
          failedJob.retries += 1;
          insertByPriority(state.queue, failedJob);
          state.dispatch();
        }
      },
    ),
  );
  return buildPoolHandle(state);
}
