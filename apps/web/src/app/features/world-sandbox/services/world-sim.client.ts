import type { WorldAvatarState, WorldMapId } from '@covenant/shared';
import type { WorldGenWorkerStat } from './world-gen.protocol';
import {
  SIM_DEFAULT_MAX_ACTORS,
  type SharedSimChannel,
  type SimActorSnapshot,
  createSharedSimChannel,
  readSimActors,
  writeSimLocalFocus,
} from './world-sim-shared.model';
import type { SimWorkerCommand, SimWorkerResponse } from './world-sim.worker';
import { WorkerBusyWindow } from './world-worker-metrics.util';

export type SimWorkerFactory = () => Worker | null;

export interface WorldSimClient {
  readonly isActive: () => boolean;
  readonly isSharedMemory: () => boolean;
  readonly setLocalFocus: (x: number, y: number, z: number, nowMs: number) => void;
  readonly upsertRemoteSample: (
    slotId: number,
    state: WorldAvatarState,
    receivedAtMs: number,
  ) => void;
  readonly removeRemote: (slotId: number) => void;
  readonly readSnapshot: (visit: (actor: SimActorSnapshot) => void) => number;
  readonly workerStats: () => readonly WorldGenWorkerStat[];
  readonly dispose: () => void;
}

const defaultSimWorkerFactory: SimWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-sim.worker', import.meta.url), { type: 'module' })
    : null;

function bindSimWorker(
  spawnWorker: SimWorkerFactory,
  channel: SharedSimChannel | null,
  mapId: WorldMapId,
  busy: WorkerBusyWindow,
  onCrash: () => void,
): Worker | null {
  let worker: Worker | null = null;
  try {
    worker = spawnWorker();
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[WorldSimClient] Não foi possível iniciar worker (${reason}).`);
    return null;
  }
  if (!worker || !channel) return worker;
  worker.addEventListener('message', (event: MessageEvent<SimWorkerResponse>) => {
    if (event.data.kind === 'tick') busy.record(event.data.durationMs, performance.now());
  });
  worker.addEventListener('error', (event) => {
    console.warn(`[WorldSimClient] Worker sim-1 falhou (${event.message || 'error'}).`);
    onCrash();
  });
  worker.postMessage({
    kind: 'init',
    buffer: channel.buffer,
    isShared: channel.isShared,
    mapId,
    maxActors: channel.maxActors,
  } satisfies SimWorkerCommand);
  return worker;
}

export function createWorldSimClient(
  mapId: WorldMapId,
  spawnWorker: SimWorkerFactory = defaultSimWorkerFactory,
  maxActors: number = SIM_DEFAULT_MAX_ACTORS,
): WorldSimClient {
  let channel: SharedSimChannel | null = createSharedSimChannel(maxActors);
  let disposed = false;
  const busy = new WorkerBusyWindow();
  let worker: Worker | null = null;
  const stopWorker = (): void => {
    if (!worker) return;
    try {
      worker.postMessage({ kind: 'stop' } satisfies SimWorkerCommand);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.debug(`[WorldSimClient] Falha ao enviar stop ao worker (${reason}).`);
    }
    worker.terminate();
    worker = null;
  };
  worker = bindSimWorker(spawnWorker, channel, mapId, busy, stopWorker);
  return {
    isActive: () => !disposed && worker !== null,
    isSharedMemory: () => Boolean(channel?.isShared),
    setLocalFocus: (x, y, z, nowMs) => {
      if (!disposed && channel) writeSimLocalFocus(channel, x, y, z, nowMs);
    },
    upsertRemoteSample: (slotId, state, receivedAtMs) => {
      if (!disposed && worker) {
        worker.postMessage({
          kind: 'upsertActor',
          slotId,
          state,
          receivedAtMs,
        } satisfies SimWorkerCommand);
      }
    },
    removeRemote: (slotId) => {
      if (!disposed && worker) {
        worker.postMessage({ kind: 'removeActor', slotId } satisfies SimWorkerCommand);
      }
    },
    readSnapshot: (visit) => (disposed || !channel ? 0 : readSimActors(channel, visit)),
    workerStats: () => (disposed || !worker ? [] : [{ id: 'sim-1', busyMs: busy.busyMs() }]),
    dispose: () => {
      disposed = true;
      stopWorker();
      channel = null;
      busy.reset();
    },
  };
}
