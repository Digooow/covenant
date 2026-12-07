import type { Scene } from '@babylonjs/core/scene';
import {
  type CharacterKitLod,
  type CharacterKitLook,
  resolveCharacterKitLoadout,
} from '@covenant/shared';
import { createPavilionContactShadow } from '../../../core/engine-ports/babylon-stage.util';
import {
  type CharacterAvatar,
  createCharacterAvatar,
} from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';

export const LOCAL_AVATAR_LOD: CharacterKitLod = 'studio';
export const REMOTE_AVATAR_LOD: CharacterKitLod = 'world';

export interface LocalAvatarSlot {
  readonly current: () => CharacterAvatar;
  readonly swap: (look: CharacterKitLook) => Promise<void>;
  readonly dispose: () => void;
}

const LOCAL_AVATAR_NAME = 'local-avatar';
const CONTACT_SHADOW_LIFT_M = 0.66;

function lookKey(look: CharacterKitLook): string {
  return [look.bodyModel, look.skinTone, look.hairStyle, look.hairColor, look.outfitStyle].join(
    '|',
  );
}

export async function createLocalAvatarSlot(
  scene: Scene,
  assets: CharacterKitAssets,
  look: CharacterKitLook,
): Promise<LocalAvatarSlot> {
  let wanted = lookKey(look);
  let shownKey = wanted;
  let avatar = await createCharacterAvatar(
    assets,
    LOCAL_AVATAR_NAME,
    resolveCharacterKitLoadout(look, LOCAL_AVATAR_LOD),
  );
  const shadow = createPavilionContactShadow(scene);
  shadow.parent = avatar.root;
  shadow.position.y += CONTACT_SHADOW_LIFT_M;

  return {
    current: () => avatar,
    swap: async (next) => {
      const key = lookKey(next);
      wanted = key;
      if (key === shownKey) return;
      const replacement = await createCharacterAvatar(
        assets,
        LOCAL_AVATAR_NAME,
        resolveCharacterKitLoadout(next, LOCAL_AVATAR_LOD),
      );
      if (key !== wanted) {
        replacement.dispose();
        return;
      }
      replacement.root.position.copyFrom(avatar.root.position);
      replacement.root.rotation.y = avatar.root.rotation.y;
      shadow.parent = replacement.root;
      avatar.dispose();
      avatar = replacement;
      shownKey = key;
    },
    dispose: () => {
      shadow.dispose();
      avatar.dispose();
    },
  };
}
