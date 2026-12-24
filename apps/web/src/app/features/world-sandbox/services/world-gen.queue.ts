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

export function insertByPriority(queue: QueuedJob[], job: QueuedJob): void {
  job.queued = true;
  let idx = queue.length;
  while (idx > 0 && (queue[idx - 1]?.priority ?? 0) > job.priority) {
    idx -= 1;
  }
  queue.splice(idx, 0, job);
}

/** Fila com muitos cancelados é refeita de uma vez, sem buscar job por job. */
const COMPACT_MIN_CANCELLED = 64;

/**
 * Cancelar só marca o job: voando rápido, milhares de pedidos saem da janela por segundo, e antes
 * cada cancelamento procurava o job na fila inteira (`indexOf` + `splice`), o que crescia com o
 * quadrado da fila.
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
}

/** Próximo job vivo da fila, descartando os cancelados que estavam na frente. */
export function shiftLiveJob(state: JobQueueState): QueuedJob | undefined {
  let next = state.queue.shift();
  while (next) {
    next.queued = false;
    if (!next.cancelled) return next;
    state.cancelledInQueue -= 1;
    next = state.queue.shift();
  }
  return undefined;
}
