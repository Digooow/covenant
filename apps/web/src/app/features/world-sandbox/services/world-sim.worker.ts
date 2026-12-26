import {
  type WorldAvatarState,
  type WorldMapId,
  type WorldMapLayout,
  getWorldMapLayout,
  nearestImageInto,
} from '@covenant/shared';
import { RemoteAvatarBuffer } from './remote-avatar-interpolation';
import {
  type MutableSimFocus,
  type SharedSimChannel,
  attachSharedSimChannel,
  publishSimActors,
  readSimLocalFocus,
} from './world-sim-shared.model';

export type SimWorkerCommand =
  | {
      readonly kind: 'init';
      readonly buffer: ArrayBufferLike;
      readonly isShared: boolean;
      readonly mapId: WorldMapId;
      readonly maxActors: number;
    }
  | {
      readonly kind: 'upsertActor';
      readonly slotId: number;
      readonly state: WorldAvatarState;
      readonly receivedAtMs: number;
    }
  | { readonly kind: 'removeActor'; readonly slotId: number }
  | { readonly kind: 'step'; readonly nowMs: number }
  | { readonly kind: 'stop' };

export type SimWorkerResponse =
  | { readonly kind: 'tick'; readonly count: number; readonly durationMs: number }
  | { readonly kind: 'error'; readonly message: string };

interface SimActorEntry {
  readonly slotId: number;
  readonly buffer: RemoteAvatarBuffer;
}

const SIM_TICK_INTERVAL_MS = 16;

let channel: SharedSimChannel | null = null;
let layout: WorldMapLayout | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const actors = new Map<number, SimActorEntry>();
const focusScratch: MutableSimFocus = { x: 0, y: 0, z: 0, nowMs: 0 };
const actorWriteScratch = {
  slotId: 0,
  x: 0,
  y: 0,
  z: 0,
  yawRad: 0,
  locomotion: 'idle' as const,
  flags: 0,
};

function runStep(nowMs: number, reportBack: boolean): void {
  if (!channel || !layout) return;
  const startedAt = performance.now();
  readSimLocalFocus(channel, focusScratch);
  const sampleNow = nowMs > 0 ? nowMs : focusScratch.nowMs;
  const entries = Array.from(actors.values());
  let written = 0;
  publishSimActors(
    channel,
    entries.length,
    (writer) => {
      for (const entry of entries) {
        const sample = entry.buffer.sampleInto(sampleNow);
        if (!sample || !layout) continue;
        nearestImageInto(layout, focusScratch, sample.position, actorWriteScratch);
        writer.write(written, {
          slotId: entry.slotId,
          x: actorWriteScratch.x,
          y: actorWriteScratch.y,
          z: actorWriteScratch.z,
          yawRad: sample.yawRad,
          locomotion: sample.locomotion,
          flags: 0,
        });
        written += 1;
      }
    },
    sampleNow,
  );
  if (reportBack) {
    postMessage({
      kind: 'tick',
      count: written,
      durationMs: performance.now() - startedAt,
    } satisfies SimWorkerResponse);
  }
}

function stopTimer(): void {
  if (timer === null) return;
  clearInterval(timer);
  timer = null;
}

function ensureTimer(): void {
  if (!channel?.isShared || timer !== null || actors.size === 0) return;
  timer = setInterval(() => {
    if (actors.size === 0) {
      stopTimer();
      return;
    }
    runStep(0, false);
  }, SIM_TICK_INTERVAL_MS);
}

function handleCommand(cmd: SimWorkerCommand): void {
  try {
    if (cmd.kind === 'init') {
      stopTimer();
      actors.clear();
      layout = getWorldMapLayout(cmd.mapId);
      channel = attachSharedSimChannel(cmd.buffer, cmd.isShared, cmd.maxActors);
      return;
    }
    if (cmd.kind === 'upsertActor') {
      let entry = actors.get(cmd.slotId);
      if (!entry) {
        entry = { slotId: cmd.slotId, buffer: new RemoteAvatarBuffer() };
        actors.set(cmd.slotId, entry);
      }
      entry.buffer.push(cmd.state, cmd.receivedAtMs);
      ensureTimer();
      return;
    }
    if (cmd.kind === 'removeActor') {
      actors.delete(cmd.slotId);
      if (actors.size === 0) stopTimer();
      return;
    }
    if (cmd.kind === 'step') {
      runStep(cmd.nowMs, true);
      return;
    }
    stopTimer();
    actors.clear();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erro no worker de simulação';
    postMessage({ kind: 'error', message } satisfies SimWorkerResponse);
  }
}

addEventListener('message', (event: MessageEvent<SimWorkerCommand>) => {
  handleCommand(event.data);
});
