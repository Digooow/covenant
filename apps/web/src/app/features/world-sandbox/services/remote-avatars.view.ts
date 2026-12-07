import { resolveCharacterKitLoadout, seededCharacterKitLook } from '@covenant/shared';
import {
  type CharacterAvatar,
  createCharacterAvatar,
} from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type { RemoteAvatarView } from '../../../core/engine-ports/world-sandbox.port';
import { REMOTE_AVATAR_LOD } from './local-avatar.slot';

export interface RemoteAvatarsView {
  readonly render: (views: readonly RemoteAvatarView[], reducedMotion: boolean) => void;
  readonly dispose: () => void;
}

export function createRemoteAvatarsView(assets: CharacterKitAssets): RemoteAvatarsView {
  const avatars = new Map<string, CharacterAvatar>();
  const pending = new Set<string>();
  let disposed = false;

  const spawn = (accountId: string) => {
    pending.add(accountId);
    const loadout = resolveCharacterKitLoadout(
      seededCharacterKitLook(accountId),
      REMOTE_AVATAR_LOD,
    );
    createCharacterAvatar(assets, `remote-${accountId}`, loadout)
      .then((avatar) => {
        pending.delete(accountId);
        if (disposed) avatar.dispose();
        else avatars.set(accountId, avatar);
      })
      .catch(() => pending.delete(accountId));
  };

  return {
    render: (views, reducedMotion) => {
      const seen = new Set<string>();
      for (const view of views) {
        seen.add(view.accountId);
        const avatar = avatars.get(view.accountId);
        if (!avatar) {
          if (!pending.has(view.accountId)) spawn(view.accountId);
          continue;
        }
        avatar.root.position.set(view.position.x, view.position.y, view.position.z);
        avatar.root.rotation.y = view.yawRad;
        avatar.animate(view.locomotion, reducedMotion);
      }
      for (const [accountId, avatar] of avatars) {
        if (seen.has(accountId)) continue;
        avatar.dispose();
        avatars.delete(accountId);
      }
    },
    dispose: () => {
      disposed = true;
      for (const avatar of avatars.values()) avatar.dispose();
      avatars.clear();
    },
  };
}
