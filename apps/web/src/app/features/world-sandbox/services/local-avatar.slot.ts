import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CharacterKitLod,
  type CharacterKitLook,
  characterKitLookKey,
  resolveCharacterKitLoadout,
} from '@covenant/shared';
import { createPavilionContactShadow } from '../../../core/engine-ports/babylon-stage.util';
import {
  type CharacterAvatar,
  createCharacterAvatar,
} from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import { attachPlanetCurvatureToMeshes } from './world-curvature.model';

export const LOCAL_AVATAR_LOD: CharacterKitLod = 'studio';
export const REMOTE_AVATAR_LOD: CharacterKitLod = 'world';

export interface LocalAvatarSlot {
  readonly current: () => CharacterAvatar;
  readonly swap: (look: CharacterKitLook) => Promise<void>;
  readonly dispose: () => void;
}

const LOCAL_AVATAR_NAME = 'local-avatar';
const CONTACT_SHADOW_LIFT_M = 0.66;

export async function createLocalAvatarSlot(
  scene: Scene,
  assets: CharacterKitAssets,
  look: CharacterKitLook,
  onWillDisposeAvatar?: (root: TransformNode) => void,
): Promise<LocalAvatarSlot> {
  let disposed = false;
  let wanted = characterKitLookKey(look);
  let shownKey = wanted;
  let avatar = await createCharacterAvatar(
    assets,
    LOCAL_AVATAR_NAME,
    resolveCharacterKitLoadout(look, LOCAL_AVATAR_LOD),
  );
  if (scene.isDisposed) {
    avatar.dispose();
    throw new Error('Scene disposed during local avatar load.');
  }
  attachPlanetCurvatureToMeshes(avatar.root.getChildMeshes(false));
  const shadow = createPavilionContactShadow(scene);
  shadow.parent = avatar.root;
  shadow.position.y += CONTACT_SHADOW_LIFT_M;

  return {
    current: () => avatar,
    swap: async (next) => {
      if (disposed || scene.isDisposed) return;
      const key = characterKitLookKey(next);
      wanted = key;
      if (key === shownKey) return;
      const replacement = await createCharacterAvatar(
        assets,
        LOCAL_AVATAR_NAME,
        resolveCharacterKitLoadout(next, LOCAL_AVATAR_LOD),
      );
      if (disposed || scene.isDisposed || key !== wanted) {
        replacement.dispose();
        return;
      }
      attachPlanetCurvatureToMeshes(replacement.root.getChildMeshes(false));
      replacement.root.position.copyFrom(avatar.root.position);
      replacement.root.rotation.y = avatar.root.rotation.y;
      shadow.parent = replacement.root;
      onWillDisposeAvatar?.(avatar.root);
      avatar.dispose();
      avatar = replacement;
      shownKey = key;
    },
    dispose: () => {
      disposed = true;
      onWillDisposeAvatar?.(avatar.root);
      shadow.dispose(false, true);
      avatar.dispose();
    },
  };
}
