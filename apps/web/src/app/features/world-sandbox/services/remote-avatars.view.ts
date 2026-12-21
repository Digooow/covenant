import {
  type CharacterAppearance,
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

interface RemoteAvatarRegistry {
  readonly assets: CharacterKitAssets;
  readonly avatars: Map<string, RemoteAvatarSlot>;
  readonly pendingKeys: Map<string, string>;
  readonly wantedKeys: Map<string, string>;
  readonly isDisposed: () => boolean;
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
  appearance: CharacterAppearance | undefined,
  lookKey: string,
): void {
  registry.pendingKeys.set(accountId, lookKey);
  const look = appearance ?? seededCharacterKitLook(accountId);
  const loadout = resolveCharacterKitLoadout(look, REMOTE_AVATAR_LOD);
  createCharacterAvatar(registry.assets, `remote-${accountId}`, loadout)
    .then((avatar) => {
      if (registry.pendingKeys.get(accountId) === lookKey) {
        registry.pendingKeys.delete(accountId);
      }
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
      if (!registry.isDisposed()) {
        const reason = error instanceof Error ? error.name : 'UnknownError';
        console.warn(`[RemoteAvatarsView] Falha ao montar avatar remoto (${reason}).`);
      }
    });
}

interface RemoteAvatarStateMaps {
  readonly registry: RemoteAvatarRegistry;
  readonly lookCache: Map<string, RemoteLookCacheEntry>;
  readonly speeds: Map<string, number>;
  readonly seen: Set<string>;
}

function renderSingleRemoteAvatar(
  state: RemoteAvatarStateMaps,
  view: RemoteAvatarView,
  dtSec: number,
  reducedMotion: boolean,
): void {
  state.seen.add(view.accountId);
  const { lookKey, appearance } = resolveDesiredLookKey(state.lookCache, view);
  state.registry.wantedKeys.set(view.accountId, lookKey);
  const slot = state.registry.avatars.get(view.accountId);
  if (slot?.lookKey !== lookKey && state.registry.pendingKeys.get(view.accountId) !== lookKey) {
    spawnRemoteAvatar(state.registry, view.accountId, appearance, lookKey);
  }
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

export function createRemoteAvatarsView(assets: CharacterKitAssets): RemoteAvatarsView {
  const avatars = new Map<string, RemoteAvatarSlot>();
  const pendingKeys = new Map<string, string>();
  const wantedKeys = new Map<string, string>();
  const lookCache = new Map<string, RemoteLookCacheEntry>();
  const speeds = new Map<string, number>();
  const seen = new Set<string>();
  let lastRenderMs: number | null = null;
  let disposed = false;
  const state: RemoteAvatarStateMaps = {
    registry: { assets, avatars, pendingKeys, wantedKeys, isDisposed: () => disposed },
    lookCache,
    speeds,
    seen,
  };

  return {
    render: (views, reducedMotion) => {
      const nowMs = performance.now();
      const dtSec = lastRenderMs === null ? 0 : (nowMs - lastRenderMs) / MS_PER_SEC;
      lastRenderMs = nowMs;
      seen.clear();
      for (const view of views) renderSingleRemoteAvatar(state, view, dtSec, reducedMotion);
      pruneAbsentRemoteAvatars(state);
    },
    dispose: () => {
      disposed = true;
      pendingKeys.clear();
      wantedKeys.clear();
      lookCache.clear();
      speeds.clear();
      for (const slot of avatars.values()) slot.avatar.dispose();
      avatars.clear();
    },
  };
}
