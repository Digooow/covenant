import { resolveCharacterKitLoadout, seededCharacterKitLook } from '@covenant/shared';
import {
  type CharacterAvatar,
  createCharacterAvatar,
} from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type { RemoteAvatarView } from '../../../core/engine-ports/world-sandbox.port';
import { locomotionPlaybackScale, resolveLocomotionClip } from './chibi-locomotion.model';
import { REMOTE_AVATAR_LOD } from './local-avatar.slot';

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

function spawnRemoteAvatar(
  assets: CharacterKitAssets,
  accountId: string,
  avatars: Map<string, CharacterAvatar>,
  pending: Set<string>,
  isDisposed: () => boolean,
): void {
  pending.add(accountId);
  const loadout = resolveCharacterKitLoadout(seededCharacterKitLook(accountId), REMOTE_AVATAR_LOD);
  createCharacterAvatar(assets, `remote-${accountId}`, loadout)
    .then((avatar) => {
      pending.delete(accountId);
      if (isDisposed() || assets.scene.isDisposed) avatar.dispose();
      else avatars.set(accountId, avatar);
    })
    .catch((error: unknown) => {
      pending.delete(accountId);
      if (!isDisposed()) {
        const reason = error instanceof Error ? error.name : 'UnknownError';
        console.warn(`[RemoteAvatarsView] Falha ao montar avatar remoto (${reason}).`);
      }
    });
}

export function createRemoteAvatarsView(assets: CharacterKitAssets): RemoteAvatarsView {
  const avatars = new Map<string, CharacterAvatar>();
  const pending = new Set<string>();
  const speeds = new Map<string, number>();
  const seen = new Set<string>();
  let lastRenderMs: number | null = null;
  let disposed = false;

  return {
    render: (views, reducedMotion) => {
      const nowMs = performance.now();
      const dtSec = lastRenderMs === null ? 0 : (nowMs - lastRenderMs) / MS_PER_SEC;
      lastRenderMs = nowMs;
      seen.clear();
      for (const view of views) {
        seen.add(view.accountId);
        const avatar = avatars.get(view.accountId);
        if (!avatar) {
          if (!pending.has(view.accountId)) {
            spawnRemoteAvatar(assets, view.accountId, avatars, pending, () => disposed);
          }
          continue;
        }
        const travelledM = Math.hypot(
          view.position.x - avatar.root.position.x,
          view.position.z - avatar.root.position.z,
        );
        const speed = smoothRemoteSpeed(speeds.get(view.accountId) ?? 0, travelledM, dtSec);
        speeds.set(view.accountId, speed);
        avatar.root.position.set(view.position.x, view.position.y, view.position.z);
        avatar.root.rotation.y = view.yawRad;
        const clip = resolveLocomotionClip(view.locomotion, speed);
        const scale = locomotionPlaybackScale(view.locomotion, speed, clip, avatar.cadence);
        avatar.play(clip, reducedMotion, scale);
      }
      for (const [accountId, avatar] of avatars) {
        if (seen.has(accountId)) continue;
        avatar.dispose();
        avatars.delete(accountId);
        speeds.delete(accountId);
      }
    },
    dispose: () => {
      disposed = true;
      pending.clear();
      speeds.clear();
      for (const avatar of avatars.values()) avatar.dispose();
      avatars.clear();
    },
  };
}
