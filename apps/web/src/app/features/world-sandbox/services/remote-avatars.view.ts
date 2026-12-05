import type { Scene } from '@babylonjs/core/scene';
import type { RemoteAvatarView } from '../../../core/engine-ports/world-sandbox.port';
import { type ChibiAvatar, createChibiAvatar, remoteChibiPalette } from './chibi-avatar.factory';
import { computeChibiPose } from './chibi-pose.model';

export interface RemoteAvatarsView {
  readonly render: (
    views: readonly RemoteAvatarView[],
    timeSec: number,
    reducedMotion: boolean,
  ) => void;
  readonly dispose: () => void;
}

/** Reconcilia os avatares remotos interpolados com instâncias chibi na cena. */
export function createRemoteAvatarsView(scene: Scene): RemoteAvatarsView {
  const avatars = new Map<string, ChibiAvatar>();

  return {
    render: (views, timeSec, reducedMotion) => {
      const seen = new Set<string>();
      for (const view of views) {
        seen.add(view.accountId);
        let avatar = avatars.get(view.accountId);
        if (!avatar) {
          avatar = createChibiAvatar(
            scene,
            `remote-${view.accountId}`,
            remoteChibiPalette(view.accountId),
          );
          avatars.set(view.accountId, avatar);
        }
        avatar.root.position.set(view.position.x, view.position.y, view.position.z);
        avatar.root.rotation.y = view.yawRad;
        avatar.applyPose(computeChibiPose(view.locomotion, timeSec, reducedMotion));
      }
      for (const [accountId, avatar] of avatars) {
        if (seen.has(accountId)) continue;
        avatar.dispose();
        avatars.delete(accountId);
      }
    },
    dispose: () => {
      for (const avatar of avatars.values()) avatar.dispose();
      avatars.clear();
    },
  };
}
