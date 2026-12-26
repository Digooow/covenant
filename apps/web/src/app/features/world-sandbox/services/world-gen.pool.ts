import type {
  WorldGenFailureHandler,
  WorldGenPool,
  WorldGenRequest,
  WorldGenResponse,
  WorldGenWorkerFactory,
} from './world-gen.protocol';
import {
  type JobQueueState,
  type QueuedJob,
  cancelPoolJob,
  insertByPriority,
  shiftLiveJob,
} from './world-gen.queue';

export type {
  WorldGenChunkResult,
  WorldGenFailureHandler,
  WorldGenFarTileResult,
  WorldGenGrassTileResult,
  WorldGenPool,
  WorldGenWorkerFactory,
  WorldGenWorkerStat,
} from './world-gen.protocol';

/**
 * Teto de workers em modo burst (MEL-92): em PCs grandes libera até 10 núcleos no
 * carregamento/voo rápido e reduz para econômico (4 ativos) na caminhada calma.
 */
const MAX_WORKERS = 10;
/** Até 11 núcleos, o teto antigo: a thread principal e a GPU do navegador seguem com folga. */
const MAX_WORKERS_SMALL_PC = 4;
const LARGE_PC_CORES = 12;
/** Núcleos deixados livres num PC grande (thread principal, GPU, áudio e sistema). */
const LARGE_PC_RESERVED_CORES = 4;
const BUSY_WINDOW_MS = 1_000;
const MAX_RECENT_WORK_SAMPLES = 64;
const MAX_JOB_RETRIES = 2;
const NO_WORKERS_REASON = 'nenhum worker de geração disponível';
const noopFailure: WorldGenFailureHandler = () => undefined;

interface WorkerSlot {
  readonly id: string;
  readonly worker: Worker;
  activeJob: QueuedJob | null;
  readonly recentWork: { readonly atMs: number; readonly durationMs: number }[];
}

export function resolveWorldGenWorkerCount(cores?: number | null): number {
  const available = cores ?? globalThis.navigator?.hardwareConcurrency ?? 2;
  if (!Number.isFinite(available) || available <= 1) return 1;
  const whole = Math.floor(available);
  if (whole >= LARGE_PC_CORES) return Math.min(whole - LARGE_PC_RESERVED_CORES, MAX_WORKERS);
  return Math.max(1, Math.min(whole - 1, MAX_WORKERS_SMALL_PC));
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

interface PoolHandleState extends JobQueueState {
  readonly slots: WorkerSlot[];
  maxActiveWorkers: number;
  nextId: number;
  disposed: boolean;
  readonly dispatch: () => void;
}

function enqueuePoolJob(
  state: PoolHandleState,
  request: WorldGenRequest,
  priority: number,
  onResponse: (response: WorldGenResponse) => void,
  onFailure: WorldGenFailureHandler = noopFailure,
): () => void {
  const job: QueuedJob = {
    id: request.id,
    request,
    priority,
    onResponse,
    onFailure,
    cancelled: false,
    retries: 0,
  };
  if (!state.disposed && state.slots.length === 0) {
    // Sem workers o job nunca rodaria; falha fora da chamada para o consumidor registrar o cancel antes.
    queueMicrotask(() => failPoolJob(state, job, NO_WORKERS_REASON));
  } else {
    insertByPriority(state.queue, job);
    state.dispatch();
  }
  return () => cancelPoolJob(state, job);
}

function failPoolJob(state: PoolHandleState, job: QueuedJob, reason: string): void {
  if (state.disposed || job.cancelled) return;
  job.cancelled = true;
  job.onFailure(reason);
}

function failQueuedJobs(state: PoolHandleState, reason: string): void {
  const queued = state.queue.splice(0, state.queue.length);
  state.cancelledInQueue = 0;
  for (const job of queued) {
    job.queued = false;
    failPoolJob(state, job, reason);
  }
}

function handleWorkerMessage(
  state: PoolHandleState,
  slot: WorkerSlot,
  event: MessageEvent<WorldGenResponse>,
): void {
  const job = slot.activeJob;
  slot.activeJob = null;
  if (slot.recentWork.length >= MAX_RECENT_WORK_SAMPLES) slot.recentWork.shift();
  slot.recentWork.push({ atMs: performance.now(), durationMs: event.data.durationMs });
  if (!state.disposed && job && !job.cancelled && job.id === event.data.id) {
    if (event.data.kind === 'error') {
      failPoolJob(state, job, event.data.message);
    } else {
      job.cancelled = true;
      job.onResponse(event.data);
    }
  }
  state.dispatch();
}

function handleWorkerCrash(state: PoolHandleState, slot: WorkerSlot, event: ErrorEvent): void {
  const failedJob = slot.activeJob;
  slot.activeJob = null;
  const reason = event.message || 'error';
  console.warn(`[WorldGenPool] Worker ${slot.id} falhou (${reason}).`);
  const slotIdx = state.slots.indexOf(slot);
  if (slotIdx >= 0) state.slots.splice(slotIdx, 1);
  slot.worker.terminate();
  if (failedJob && !failedJob.cancelled) {
    if (state.slots.length > 0 && failedJob.retries < MAX_JOB_RETRIES) {
      failedJob.retries += 1;
      insertByPriority(state.queue, failedJob);
    } else {
      failPoolJob(state, failedJob, reason);
    }
  }
  if (state.slots.length === 0) {
    console.warn('[WorldGenPool] Todos os workers caíram; os jobs na fila foram encerrados.');
    failQueuedJobs(state, NO_WORKERS_REASON);
    return;
  }
  state.dispatch();
}

function disposePoolState(state: PoolHandleState): void {
  state.disposed = true;
  state.queue.length = 0;
  state.cancelledInQueue = 0;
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
    queuedJobs: () => state.queue.length - state.cancelledInQueue,
    setMaxActiveWorkers: (limit) => {
      const next = Number.isFinite(limit)
        ? Math.max(1, Math.min(Math.floor(limit), MAX_WORKERS))
        : MAX_WORKERS;
      if (next === state.maxActiveWorkers) return;
      state.maxActiveWorkers = next;
      state.dispatch();
    },
    // A resposta do worker já tem o formato do resultado; só filtramos pelo tipo do job.
    enqueueChunk: (mapId, key, priority, onDone, onFailure) =>
      enqueuePoolJob(
        state,
        { id: nextJobId(), kind: 'chunk', mapId, key },
        priority,
        (res) => {
          if (res.kind === 'chunk') onDone(res);
        },
        onFailure,
      ),
    enqueueFarTile: (mapId, level, tile, { openMask, openCount }, priority, onDone, onFailure) =>
      enqueuePoolJob(
        state,
        { id: nextJobId(), kind: 'farTile', mapId, level, tile, openMask, openCount },
        priority,
        (res) => {
          if (res.kind === 'farTile') onDone(res);
        },
        onFailure,
      ),
    enqueueGrassTile: (mapId, tile, tier, ring, priority, onDone, onFailure) =>
      enqueuePoolJob(
        state,
        { id: nextJobId(), kind: 'grassTile', mapId, tile, tier, ring },
        priority,
        (res) => {
          if (res.kind === 'grassTile') onDone(res);
        },
        onFailure,
      ),
    dispose: () => disposePoolState(state),
  };
}

export function createWorldGenPool(
  spawnWorker: WorldGenWorkerFactory = defaultWorldGenWorkerFactory,
  workerCount: number = resolveWorldGenWorkerCount(),
): WorldGenPool {
  const state: PoolHandleState = {
    slots: [] as WorkerSlot[],
    queue: [] as QueuedJob[],
    cancelledInQueue: 0,
    maxActiveWorkers: MAX_WORKERS,
    nextId: 1,
    disposed: false,
    dispatch: (): void => {
      if (state.disposed) return;
      let busyCount = 0;
      for (const slot of state.slots) {
        if (slot.activeJob) busyCount += 1;
      }
      for (const slot of state.slots) {
        if (slot.activeJob) continue;
        if (busyCount >= state.maxActiveWorkers) return;
        const next = shiftLiveJob(state);
        if (!next) return;
        slot.activeJob = next;
        busyCount += 1;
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
      (slot, event) => handleWorkerMessage(state, slot, event),
      (slot, event) => handleWorkerCrash(state, slot, event),
    ),
  );
  return buildPoolHandle(state);
}
