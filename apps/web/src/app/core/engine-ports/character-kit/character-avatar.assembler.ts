import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { AssetContainer, InstantiatedEntries } from '@babylonjs/core/assetContainer';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {
  type AvatarLocomotion,
  CHARACTER_KIT_SLOTS,
  type CharacterKitClip,
  type CharacterKitLoadout,
  characterKitAnimationFile,
  characterKitLoadoutBodyFile,
  characterKitClipFor,
  characterKitPartFiles,
} from '@covenant/shared';
import type { CharacterKitAssets } from './character-kit.assets';
import { skeletonsShareRig, unprefixedName } from './character-kit.rig';

export interface CharacterAvatar {
  readonly root: TransformNode;
  readonly animate: (
    locomotion: AvatarLocomotion,
    reducedMotion: boolean,
    playbackScale?: number,
  ) => void;
  readonly play: (clip: CharacterKitClip, reducedMotion: boolean, playbackScale?: number) => void;
  readonly dispose: () => void;
}

const CLIP_BLEND_SPEED = 0.16;
/** Clipe usado quando o herói com animações próprias não tem o pedido (pulo, golpe...). */
const OWN_RIG_FALLBACK_CLIP: CharacterKitClip = 'idle';
const REDUCED_MOTION_SPEED = 0.6;
const CLIP_FALLBACKS: Readonly<Partial<Record<CharacterKitClip, readonly CharacterKitClip[]>>> = {
  sprint: ['run'],
  jump_start: ['jump'],
  roll: ['run'],
};

function resolveClipGroup(
  clips: ReadonlyMap<string, AnimationGroup>,
  clip: CharacterKitClip,
  allowOwnFallback: boolean,
): AnimationGroup | undefined {
  const direct = clips.get(clip);
  if (direct) return direct;
  for (const alt of CLIP_FALLBACKS[clip] ?? []) {
    const found = clips.get(alt);
    if (found) return found;
  }
  return allowOwnFallback ? clips.get(OWN_RIG_FALLBACK_CLIP) : undefined;
}

export function prepareKitMeshes(
  meshes: readonly AbstractMesh[],
  loadout: Pick<CharacterKitLoadout, 'skinColorHex' | 'hairColorHex'>,
): void {
  const skin = Color3.FromHexString(loadout.skinColorHex).toLinearSpace();
  const hair = Color3.FromHexString(loadout.hairColorHex).toLinearSpace();
  for (const node of meshes) {
    node.hasVertexAlpha = false;
    const material = node.material;
    if (!(material instanceof PBRMaterial)) continue;
    const role = unprefixedName(material.name);
    if (role === 'skin') material.albedoColor = skin;
    if (role === 'hair' || role === 'brows') material.albedoColor = hair;
  }
}

function meshesOf(entries: InstantiatedEntries): AbstractMesh[] {
  return entries.rootNodes.flatMap((root) => root.getChildMeshes(false));
}

function attachPart(entries: InstantiatedEntries, body: Skeleton, parent: TransformNode): boolean {
  const own = entries.skeletons[0];
  if (!own || !skeletonsShareRig(body, own)) return false;
  for (const mesh of meshesOf(entries)) {
    if (mesh.skeleton) mesh.skeleton = body;
    mesh.parent = parent;
  }
  for (const bone of own.bones) bone.getTransformNode()?.dispose(false, false);
  own.dispose();
  return true;
}

function withBlending(group: AnimationGroup): AnimationGroup {
  group.enableBlending = true;
  group.blendingSpeed = CLIP_BLEND_SPEED;
  return group;
}

/** Animações que vieram dentro do próprio arquivo do herói (rig do Tripo), sem retarget. */
function ownClips(entries: InstantiatedEntries): Map<string, AnimationGroup> {
  const clips = new Map<string, AnimationGroup>();
  for (const group of entries.animationGroups) {
    group.stop();
    clips.set(unprefixedName(group.name), withBlending(group));
  }
  return clips;
}

function bindClips(
  animations: AssetContainer,
  name: string,
  nodes: ReadonlyMap<string, TransformNode>,
): Map<string, AnimationGroup> {
  const clips = new Map<string, AnimationGroup>();
  for (const source of animations.animationGroups) {
    const clone = source.clone(
      `${name}:${source.name}`,
      (target: { name?: string }) => nodes.get(unprefixedName(target.name ?? '')) ?? null,
    );
    clips.set(source.name, withBlending(clone));
  }
  return clips;
}

function collectNodes(root: TransformNode): Map<string, TransformNode> {
  const nodes = new Map<string, TransformNode>();
  for (const node of root.getDescendants(false)) {
    if (node instanceof TransformNode && !(node instanceof AbstractMesh)) {
      nodes.set(unprefixedName(node.name), node);
    }
  }
  return nodes;
}

function hideCoveredRegions(root: TransformNode, loadout: CharacterKitLoadout): void {
  const covered = new Set(
    CHARACTER_KIT_SLOTS.filter((slot) => loadout.equipment[slot]).map((slot) => `Body_${slot}`),
  );
  for (const mesh of root.getChildMeshes(false)) {
    if (covered.has(unprefixedName(mesh.name))) mesh.setEnabled(false);
  }
}

function clipsFor(
  body: InstantiatedEntries,
  animations: AssetContainer | null,
  name: string,
): Map<string, AnimationGroup> {
  if (!animations) return ownClips(body);
  const bodyRoot = body.rootNodes[0];
  return bodyRoot
    ? bindClips(animations, name, collectNodes(bodyRoot as TransformNode))
    : new Map();
}

export async function createCharacterAvatar(
  assets: CharacterKitAssets,
  name: string,
  loadout: CharacterKitLoadout,
): Promise<CharacterAvatar> {
  const parts = characterKitPartFiles(loadout);
  const animationFile = loadout.ownAnimations ? null : characterKitAnimationFile();
  const [bodyContainer, animations, ...partContainers] = await Promise.all([
    assets.load(characterKitLoadoutBodyFile(loadout)),
    animationFile ? assets.load(animationFile) : null,
    ...parts.map((part) => assets.load(part.url)),
  ]);
  if (assets.scene.isDisposed) {
    throw new Error('Scene disposed during avatar assembly.');
  }
  const root = new TransformNode(`${name}-root`, assets.scene);
  const prefix = (source: string) => `${name}:${source}`;
  const body = bodyContainer.instantiateModelsToScene(prefix, true, { doNotInstantiate: true });
  const bodyRoot = body.rootNodes[0];
  const skeleton = body.skeletons[0];
  const extras: InstantiatedEntries[] = [];
  if (bodyRoot && skeleton) {
    bodyRoot.parent = root;
    for (const container of partContainers) {
      const entries = container.instantiateModelsToScene(prefix, true, { doNotInstantiate: true });
      prepareKitMeshes(meshesOf(entries), loadout);
      if (attachPart(entries, skeleton, bodyRoot as TransformNode)) extras.push(entries);
      else entries.dispose();
    }
    hideCoveredRegions(bodyRoot as TransformNode, loadout);
  }
  prepareKitMeshes(meshesOf(body), loadout);
  const clips = clipsFor(body, animations, name);
  let active: AnimationGroup | null = null;
  const play = (clip: CharacterKitClip, reducedMotion: boolean, playbackScale = 1) => {
    const group = resolveClipGroup(clips, clip, !animations);
    if (!group) return;
    group.speedRatio = (reducedMotion ? REDUCED_MOTION_SPEED : 1) * playbackScale;
    if (group === active) return;
    active?.stop();
    group.start(true, group.speedRatio);
    active = group;
  };

  return {
    root,
    animate: (locomotion, reducedMotion, playbackScale) =>
      play(characterKitClipFor(locomotion), reducedMotion, playbackScale),
    play,
    dispose: () => {
      const materials = new Set(root.getChildMeshes(false).flatMap((mesh) => mesh.material ?? []));
      for (const group of clips.values()) group.dispose();
      for (const entries of extras) entries.dispose();
      body.dispose();
      root.dispose(false, false);
      for (const material of materials) material.dispose(false, false);
    },
  };
}
