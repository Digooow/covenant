import {
  type CharacterAppearance,
  type CharacterKitLook,
  DEFAULT_CHARACTER_KIT_LOOK,
  characterKitLookKey,
  resolveCharacterKitLoadout,
  seededCharacterKitLook,
} from '@covenant/shared';
import {
  type CharacterAvatar,
  createCharacterAvatar,
} from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type { RemoteAvatarView } from '../../../core/engine-ports/world-sandbox.port';
import { locomotionPlaybackScale, resolveLocomotionClip } from './chibi-locomotion.model';
import { REMOTE_AVATAR_LOD } from './local-avatar.slot';
import { attachPlanetCurvatureToMeshes } from './world-curvature.model';

const SPEED_SMOOTHING_PER_SEC = 8;
const MS_PER_SEC = 1000;

/** Espera entre tentativas de montar um visual remoto que falhou (dobra a cada falha, com teto). */
export const REMOTE_LOOK_RETRY = {
  BASE_BACKOFF_MS: 5_000,
  MAX_BACKOFF_MS: 60_000,
  /** A partir desta falha seguida o jogador remoto aparece com o visual padrão enquanto espera. */
  FAILURES_BEFORE_FALLBACK: 3,
} as const;

const FALLBACK_LOOK_KEY = characterKitLookKey(DEFAULT_CHARACTER_KIT_LOOK);

export function smoothRemoteSpeed(
  previousSpeed: number,
  travelledM: number,
  dtSec: number,
): number {
  if (dtSec <= 0) return previousSpeed;
  const blend = Math.min(1, dtSec * SPEED_SMOOTHING_PER_SEC);
  return previousSpeed + (travelledM / dtSec - previousSpeed) * blend;
}

export interface RemoteAvatarsView {
  readonly render: (views: readonly RemoteAvatarView[], reducedMotion: boolean) => void;
  readonly dispose: () => void;
}

interface RemoteAvatarSlot {
  readonly avatar: CharacterAvatar;
  readonly lookKey: string;
}

interface RemoteLookCacheEntry {
  readonly appearanceRef: CharacterAppearance | undefined;
  readonly lookKey: string;
}

interface RemoteLookFailure {
  count: number;
  retryAtMs: number;
}

interface RemoteAvatarRegistry {
  readonly assets: CharacterKitAssets;
  readonly assembleAvatar: typeof createCharacterAvatar;
  readonly avatars: Map<string, RemoteAvatarSlot>;
  readonly pendingKeys: Map<string, string>;
  readonly wantedKeys: Map<string, string>;
  /** Falhas por lookKey: evita pedir o mesmo GLB quebrado a cada quadro. */
  readonly failures: Map<string, RemoteLookFailure>;
  readonly isDisposed: () => boolean;
}

/** Registra a falha e devolve quantos ms esperar antes de tentar esse visual de novo. */
function recordLookFailure(registry: RemoteAvatarRegistry, lookKey: string, nowMs: number): number {
  const previous = registry.failures.get(lookKey);
  const count = (previous?.count ?? 0) + 1;
  const backoffMs = Math.min(
    REMOTE_LOOK_RETRY.BASE_BACKOFF_MS * 2 ** (count - 1),
    REMOTE_LOOK_RETRY.MAX_BACKOFF_MS,
  );
  if (previous) {
    previous.count = count;
    previous.retryAtMs = nowMs + backoffMs;
  } else {
    registry.failures.set(lookKey, { count, retryAtMs: nowMs + backoffMs });
  }
  return backoffMs;
}

function isLookCoolingDown(
  registry: RemoteAvatarRegistry,
  lookKey: string,
  nowMs: number,
): boolean {
  const failure = registry.failures.get(lookKey);
  return failure !== undefined && nowMs < failure.retryAtMs;
}

/** Visual que falhou demais e ainda está esperando: mostra o padrão no lugar. */
function shouldUseFallbackLook(
  registry: RemoteAvatarRegistry,
  lookKey: string,
  nowMs: number,
): boolean {
  if (lookKey === FALLBACK_LOOK_KEY) return false;
  const failure = registry.failures.get(lookKey);
  return (
    failure !== undefined &&
    failure.count >= REMOTE_LOOK_RETRY.FAILURES_BEFORE_FALLBACK &&
    nowMs < failure.retryAtMs
  );
}

function resolveDesiredLookKey(
  cache: Map<string, RemoteLookCacheEntry>,
  view: RemoteAvatarView,
): { readonly lookKey: string; readonly appearance: CharacterAppearance | undefined } {
  const cached = cache.get(view.accountId);
  if (cached?.lookKey !== undefined && cached.appearanceRef === view.appearance) {
    return { lookKey: cached.lookKey, appearance: view.appearance };
  }
  const look = view.appearance ?? seededCharacterKitLook(view.accountId);
  const lookKey = characterKitLookKey(look);
  cache.set(view.accountId, { appearanceRef: view.appearance, lookKey });
  return { lookKey, appearance: view.appearance };
}

function spawnRemoteAvatar(
  registry: RemoteAvatarRegistry,
  accountId: string,
  look: CharacterKitLook,
  lookKey: string,
): void {
  registry.pendingKeys.set(accountId, lookKey);
  const loadout = resolveCharacterKitLoadout(look, REMOTE_AVATAR_LOD);
  registry
    .assembleAvatar(registry.assets, `remote-${accountId}`, loadout)
    .then((avatar) => {
      if (registry.pendingKeys.get(accountId) === lookKey) {
        registry.pendingKeys.delete(accountId);
      }
      registry.failures.delete(lookKey);
      if (
        registry.isDisposed() ||
        registry.assets.scene.isDisposed ||
        registry.wantedKeys.get(accountId) !== lookKey
      ) {
        avatar.dispose();
        return;
      }
      const previous = registry.avatars.get(accountId);
      attachPlanetCurvatureToMeshes(avatar.root.getChildMeshes(false));
      if (previous) {
        avatar.root.position.copyFrom(previous.avatar.root.position);
        avatar.root.rotation.y = previous.avatar.root.rotation.y;
        previous.avatar.dispose();
      }
      registry.avatars.set(accountId, { avatar, lookKey });
    })
    .catch((error: unknown) => {
      if (registry.pendingKeys.get(accountId) === lookKey) {
        registry.pendingKeys.delete(accountId);
      }
      if (registry.isDisposed()) return;
      const waitSec = recordLookFailure(registry, lookKey, performance.now()) / MS_PER_SEC;
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(
        `[RemoteAvatarsView] Avatar remoto falhou (${reason}); nova tentativa em ${waitSec} s.`,
      );
    });
}

interface RemoteAvatarStateMaps {
  readonly registry: RemoteAvatarRegistry;
  readonly lookCache: Map<string, RemoteLookCacheEntry>;
  readonly speeds: Map<string, number>;
  readonly seen: Set<string>;
}

function ensureRemoteAvatarLook(
  registry: RemoteAvatarRegistry,
  view: RemoteAvatarView,
  desired: { readonly lookKey: string; readonly appearance: CharacterAppearance | undefined },
  nowMs: number,
): RemoteAvatarSlot | undefined {
  const fallback = shouldUseFallbackLook(registry, desired.lookKey, nowMs);
  const lookKey = fallback ? FALLBACK_LOOK_KEY : desired.lookKey;
  registry.wantedKeys.set(view.accountId, lookKey);
  const slot = registry.avatars.get(view.accountId);
  if (
    slot?.lookKey !== lookKey &&
    registry.pendingKeys.get(view.accountId) !== lookKey &&
    !isLookCoolingDown(registry, lookKey, nowMs)
  ) {
    const look = fallback
      ? DEFAULT_CHARACTER_KIT_LOOK
      : (desired.appearance ?? seededCharacterKitLook(view.accountId));
    spawnRemoteAvatar(registry, view.accountId, look, lookKey);
  }
  return slot;
}

function renderSingleRemoteAvatar(
  state: RemoteAvatarStateMaps,
  view: RemoteAvatarView,
  frame: { readonly dtSec: number; readonly nowMs: number },
  reducedMotion: boolean,
): void {
  state.seen.add(view.accountId);
  const desired = resolveDesiredLookKey(state.lookCache, view);
  const slot = ensureRemoteAvatarLook(state.registry, view, desired, frame.nowMs);
  const dtSec = frame.dtSec;
  if (!slot) return;
  const { avatar } = slot;
  const travelledM = Math.hypot(
    view.position.x - avatar.root.position.x,
    view.position.z - avatar.root.position.z,
  );
  const speed = smoothRemoteSpeed(state.speeds.get(view.accountId) ?? 0, travelledM, dtSec);
  state.speeds.set(view.accountId, speed);
  avatar.root.position.set(view.position.x, view.position.y, view.position.z);
  avatar.root.rotation.y = view.yawRad;
  const clip = resolveLocomotionClip(view.locomotion, speed);
  const scale = locomotionPlaybackScale(view.locomotion, speed, clip, avatar.cadence);
  avatar.play(clip, reducedMotion, scale);
}

function pruneAbsentRemoteAvatars(state: RemoteAvatarStateMaps): void {
  for (const [accountId, slot] of state.registry.avatars) {
    if (state.seen.has(accountId)) continue;
    slot.avatar.dispose();
    state.registry.avatars.delete(accountId);
  }
  for (const accountId of state.registry.wantedKeys.keys()) {
    if (state.seen.has(accountId)) continue;
    state.registry.wantedKeys.delete(accountId);
    state.registry.pendingKeys.delete(accountId);
    state.lookCache.delete(accountId);
    state.speeds.delete(accountId);
  }
}

export function createRemoteAvatarsView(
  assets: CharacterKitAssets,
  assembleAvatar: typeof createCharacterAvatar = createCharacterAvatar,
): RemoteAvatarsView {
  const avatars = new Map<string, RemoteAvatarSlot>();
  const pendingKeys = new Map<string, string>();
  const wantedKeys = new Map<string, string>();
  const lookCache = new Map<string, RemoteLookCacheEntry>();
  const speeds = new Map<string, number>();
  const seen = new Set<string>();
  const failures = new Map<string, RemoteLookFailure>();
  const frame = { dtSec: 0, nowMs: 0 };
  let lastRenderMs: number | null = null;
  let disposed = false;
  const state: RemoteAvatarStateMaps = {
    registry: {
      assets,
      assembleAvatar,
      avatars,
      pendingKeys,
      wantedKeys,
      failures,
      isDisposed: () => disposed,
    },
    lookCache,
    speeds,
    seen,
  };

  return {
    render: (views, reducedMotion) => {
      const nowMs = performance.now();
      frame.dtSec = lastRenderMs === null ? 0 : (nowMs - lastRenderMs) / MS_PER_SEC;
      frame.nowMs = nowMs;
      lastRenderMs = nowMs;
      seen.clear();
      for (const view of views) renderSingleRemoteAvatar(state, view, frame, reducedMotion);
      pruneAbsentRemoteAvatars(state);
    },
    dispose: () => {
      disposed = true;
      pendingKeys.clear();
      wantedKeys.clear();
      lookCache.clear();
      speeds.clear();
      failures.clear();
      for (const slot of avatars.values()) slot.avatar.dispose();
      avatars.clear();
    },
  };
}
