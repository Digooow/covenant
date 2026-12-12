import { WORLD_SYNC_LIMITS } from '@covenant/shared';
import type { LocalAvatarFrame } from '../../../core/engine-ports/world-sandbox.port';

const KEEPALIVE_SHARE_OF_TTL = 3;

export const WORLD_PRESENCE_KEEPALIVE_MS =
  (WORLD_SYNC_LIMITS.PRESENCE_TTL_SEC * 1000) / KEEPALIVE_SHARE_OF_TTL;

export function restingFrame(frame: LocalAvatarFrame): LocalAvatarFrame {
  return { ...frame, velocity: { x: 0, y: 0, z: 0 }, locomotion: 'idle' };
}

export interface WorldSessionSuspensionHooks {
  readonly pause: () => void;
  readonly resume: () => void;
  readonly keepAlive: () => void;
}

export interface WorldSessionSuspension {
  readonly set: (suspended: boolean) => void;
  readonly suspended: () => boolean;
  readonly dispose: () => void;
}

export function createWorldSessionSuspension(
  hooks: WorldSessionSuspensionHooks,
  keepaliveMs = WORLD_PRESENCE_KEEPALIVE_MS,
): WorldSessionSuspension {
  let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

  const stopKeepalive = () => {
    if (keepaliveTimer !== null) clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  };

  return {
    set: (suspended) => {
      if (suspended === (keepaliveTimer !== null)) return;
      if (!suspended) {
        stopKeepalive();
        hooks.resume();
        return;
      }
      hooks.pause();
      hooks.keepAlive();
      keepaliveTimer = setInterval(hooks.keepAlive, keepaliveMs);
    },
    suspended: () => keepaliveTimer !== null,
    dispose: stopKeepalive,
  };
}

export interface SwitchableInput<TState> {
  readonly read: () => TState;
  readonly dispose: () => void;
}

export interface PausableInput<TState> extends SwitchableInput<TState> {
  readonly pause: () => void;
  readonly resume: () => void;
  readonly reset: () => void;
}

export function createPausableInput<TState>(
  bind: () => SwitchableInput<TState>,
  idle: TState,
): PausableInput<TState> {
  let active: SwitchableInput<TState> | null = bind();
  const release = () => {
    active?.dispose();
    active = null;
  };
  return {
    read: () => active?.read() ?? idle,
    pause: release,
    resume: () => {
      active ??= bind();
    },
    reset: () => {
      if (!active) return;
      release();
      active = bind();
    },
    dispose: release,
  };
}

export interface SuspendableRenderLoop {
  readonly start: () => void;
  readonly stop: () => void;
}

export function bindWorldSceneSuspension(
  loop: SuspendableRenderLoop,
  input: PausableInput<unknown>,
  onResumed: () => void,
  keepAlive: () => void,
): WorldSessionSuspension {
  loop.start();
  return createWorldSessionSuspension({
    pause: () => {
      loop.stop();
      input.pause();
    },
    resume: () => {
      input.resume();
      onResumed();
      loop.start();
    },
    keepAlive,
  });
}
