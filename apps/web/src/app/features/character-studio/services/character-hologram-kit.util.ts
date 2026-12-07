import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import {
  CHARACTER_KIT_SHOWCASE_CLIPS,
  type CharacterKitLod,
  type CharacterKitLook,
  resolveCharacterKitLoadout,
} from '@covenant/shared';
import type { CharacterHologramMediaState } from '../../../core/engine-ports/avatar-stage.port';
import {
  type CharacterAvatar,
  createCharacterAvatar,
} from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import {
  type CharacterKitAssets,
  createCharacterKitAssets,
} from '../../../core/engine-ports/character-kit/character-kit.assets';

export const STUDIO_AVATAR_LOD: CharacterKitLod = 'studio';
const STUDIO_AVATAR_NAME = 'studio-avatar';
const STUDIO_AVATAR_HEIGHT = 1.52;
const STUDIO_FLOOR_Y = -0.66;
const DEFAULT_CLIP_INDEX = 0;

export interface StudioAvatarRuntime {
  readonly assets: CharacterKitAssets;
  readonly anchor: TransformNode;
  avatar: CharacterAvatar | null;
  shownKey: string | null;
  wantedKey: string | null;
  clipIndex: number;
  reducedMotion: boolean;
}

export function createStudioAvatarRuntime(
  scene: Scene,
  anchor: TransformNode,
  assets: CharacterKitAssets = createCharacterKitAssets(scene),
): StudioAvatarRuntime {
  return {
    assets,
    anchor,
    avatar: null,
    shownKey: null,
    wantedKey: null,
    clipIndex: DEFAULT_CLIP_INDEX,
    reducedMotion: false,
  };
}

function lookKey(look: CharacterKitLook): string {
  return [look.bodyModel, look.skinTone, look.hairStyle, look.hairColor, look.outfitStyle].join(
    '|',
  );
}

function showcaseMediaState(clipIndex: number): CharacterHologramMediaState {
  return {
    kind: 'glb-animated',
    animations: CHARACTER_KIT_SHOWCASE_CLIPS.map(([, label], index) => ({ index, label })),
    activeAnimationIndex: clipIndex,
  };
}

function fitToStage(avatar: CharacterAvatar): void {
  const { min, max } = avatar.root.getHierarchyBoundingVectors(true);
  const height = max.y - min.y;
  if (height <= 0) return;
  const scale = STUDIO_AVATAR_HEIGHT / height;
  avatar.root.scaling.setAll(scale);
  avatar.root.position.y = STUDIO_FLOOR_Y - min.y * scale;
}

function playActiveClip(runtime: StudioAvatarRuntime): void {
  const entry = CHARACTER_KIT_SHOWCASE_CLIPS[runtime.clipIndex];
  if (entry) runtime.avatar?.play(entry[0], runtime.reducedMotion);
}

export async function showStudioLook(params: {
  readonly runtime: StudioAvatarRuntime;
  readonly look: CharacterKitLook;
  readonly isDisposed: () => boolean;
  readonly onMediaState?: (media: CharacterHologramMediaState) => void;
}): Promise<void> {
  const { runtime, look, isDisposed, onMediaState } = params;
  const key = lookKey(look);
  if (key === runtime.wantedKey) return;
  runtime.wantedKey = key;
  if (key === runtime.shownKey) return;
  if (!runtime.avatar)
    onMediaState?.({ kind: 'loading', animations: [], activeAnimationIndex: -1 });
  try {
    const next = await createCharacterAvatar(
      runtime.assets,
      STUDIO_AVATAR_NAME,
      resolveCharacterKitLoadout(look, STUDIO_AVATAR_LOD),
    );
    if (isDisposed() || key !== runtime.wantedKey) {
      next.dispose();
      return;
    }
    next.root.parent = runtime.anchor;
    fitToStage(next);
    runtime.avatar?.dispose();
    runtime.avatar = next;
    runtime.shownKey = key;
    playActiveClip(runtime);
    onMediaState?.(showcaseMediaState(runtime.clipIndex));
  } catch {
    if (runtime.wantedKey === key) runtime.wantedKey = runtime.shownKey;
    if (!runtime.avatar && !isDisposed()) {
      onMediaState?.({ kind: 'fallback-2d', animations: [], activeAnimationIndex: -1 });
    }
  }
}

export function selectStudioClip(runtime: StudioAvatarRuntime, index: number): void {
  if (!CHARACTER_KIT_SHOWCASE_CLIPS[index]) return;
  runtime.clipIndex = index;
  playActiveClip(runtime);
}

export function syncStudioMotion(runtime: StudioAvatarRuntime, reducedMotion: boolean): void {
  if (runtime.reducedMotion === reducedMotion) return;
  runtime.reducedMotion = reducedMotion;
  playActiveClip(runtime);
}

export function disposeStudioAvatar(runtime: StudioAvatarRuntime): void {
  runtime.wantedKey = null;
  runtime.avatar?.dispose();
  runtime.avatar = null;
  runtime.shownKey = null;
  runtime.assets.dispose();
}
