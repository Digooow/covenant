import type {
  WorldGenFailureHandler,
  WorldGenRequest,
  WorldGenResponse,
} from './world-gen.protocol';

/** Fila de prioridade dos pedidos aos workers do mundo (só motor). */
export interface QueuedJob {
  readonly id: number;
  readonly request: WorldGenRequest;
  readonly priority: number;
  readonly onResponse: (response: WorldGenResponse) => void;
  readonly onFailure: WorldGenFailureHandler;
  /** Cancelado pelo consumidor ou já encerrado (resposta ou falha entregue). */
  cancelled: boolean;
  retries: number;
  /** Ainda está na fila (cancelar só marca; a fila descarta ao chegar a vez ou ao compactar). */
  queued?: boolean;
}

/** O que a fila precisa do estado do pool. */
export interface JobQueueState {
  readonly queue: QueuedJob[];
  /** Jobs cancelados que ainda ocupam lugar na fila. */
  cancelledInQueue: number;
}

function isBefore(a: QueuedJob, b: QueuedJob): boolean {
  return a.priority < b.priority || (a.priority === b.priority && a.id < b.id);
}

function siftUp(queue: QueuedJob[], startIdx: number): void {
  let idx = startIdx;
  const item = queue[idx];
  if (!item) return;
  while (idx > 0) {
    const parentIdx = (idx - 1) >> 1;
    const parent = queue[parentIdx];
    if (!parent || !isBefore(item, parent)) break;
    queue[idx] = parent;
    idx = parentIdx;
  }
  queue[idx] = item;
}

function siftDown(queue: QueuedJob[], startIdx: number): void {
  const len = queue.length;
  let idx = startIdx;
  const item = queue[idx];
  if (!item) return;
  for (;;) {
    const leftIdx = idx * 2 + 1;
    if (leftIdx >= len) break;
    const rightIdx = leftIdx + 1;
    let bestIdx = leftIdx;
    const left = queue[leftIdx];
    const right = queue[rightIdx];
    if (rightIdx < len && right && left && isBefore(right, left)) {
      bestIdx = rightIdx;
    }
    const best = queue[bestIdx];
    if (!best || !isBefore(best, item)) break;
    queue[idx] = best;
    idx = bestIdx;
  }
  queue[idx] = item;
}

function popHeap(queue: QueuedJob[]): QueuedJob | undefined {
  if (queue.length === 0) return undefined;
  const top = queue[0];
  const last = queue.pop();
  if (queue.length > 0 && last) {
    queue[0] = last;
    siftDown(queue, 0);
  }
  return top;
}

export function insertByPriority(queue: QueuedJob[], job: QueuedJob): void {
  job.queued = true;
  queue.push(job);
  siftUp(queue, queue.length - 1);
}

/** Fila com muitos cancelados é refeita de uma vez, sem buscar job por job. */
const COMPACT_MIN_CANCELLED = 64;

/**
 * Cancelar só marca o job: voando rápido, milhares de pedidos saem da janela por segundo, e antes
 * cada cancelamento procurava o job na fila inteira (`indexOf` + `splice`), o que crescia com o
 * quadrado da fila. Ao compactar, refaz o binary min-heap em O(N).
 */
export function cancelPoolJob(state: JobQueueState, job: QueuedJob): void {
  if (job.queued && !job.cancelled) state.cancelledInQueue += 1;
  job.cancelled = true;
  if (
    state.cancelledInQueue < COMPACT_MIN_CANCELLED ||
    state.cancelledInQueue * 2 < state.queue.length
  ) {
    return;
  }
  let kept = 0;
  for (const queued of state.queue) {
    if (queued.cancelled) {
      queued.queued = false;
    } else {
      state.queue[kept] = queued;
      kept += 1;
    }
  }
  state.queue.length = kept;
  state.cancelledInQueue = 0;
  for (let i = (kept >> 1) - 1; i >= 0; i -= 1) {
    siftDown(state.queue, i);
  }
}

/** Próximo job vivo da fila em O(log N), descartando os cancelados que estavam no topo. */
export function shiftLiveJob(state: JobQueueState): QueuedJob | undefined {
  let next = popHeap(state.queue);
  while (next) {
    next.queued = false;
    if (!next.cancelled) return next;
    state.cancelledInQueue -= 1;
    next = popHeap(state.queue);
  }
  return undefined;
}
