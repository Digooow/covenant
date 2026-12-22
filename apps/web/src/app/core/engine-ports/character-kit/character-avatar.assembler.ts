import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { AssetContainer, InstantiatedEntries } from '@babylonjs/core/assetContainer';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {
  CHARACTER_KIT_SLOTS,
  type CharacterKitLoadout,
  characterKitAnimationFile,
  characterKitLoadoutBodyFile,
  characterKitPartFiles,
} from '@covenant/shared';
import type { CharacterKitAssets } from './character-kit.assets';
import { skeletonsShareRig, unprefixedName } from './character-kit.rig';
import {
  type ClipCadenceTable,
  KIT_CLIP_CADENCE,
  TRIPO_OWN_RIG_CLIP_CADENCE,
} from './character-clip-cadence';
import { type PlayClip, createClipPlayer } from './character-clip-player';

export interface CharacterAvatar {
  readonly root: TransformNode;
  readonly play: PlayClip;
  /** Velocidade natural de cada clipe de passos, para o ritmo casar com o deslocamento. */
  readonly cadence: ClipCadenceTable;
  readonly dispose: () => void;
}

function tintColorForRole(
  role: string,
  loadout: Pick<CharacterKitLoadout, 'skinColorHex' | 'hairColorHex'>,
): string | null {
  if (role === 'skin') return loadout.skinColorHex;
  if (role === 'hair' || role === 'brows') return loadout.hairColorHex;
  return null;
}

export function prepareKitMeshes(
  meshes: readonly AbstractMesh[],
  loadout: Pick<CharacterKitLoadout, 'skinColorHex' | 'hairColorHex'>,
  resolveTintedMaterial?: (source: PBRMaterial, colorHex: string) => PBRMaterial,
): void {
  const linearCache = resolveTintedMaterial ? null : new Map<string, Color3>();
  for (const node of meshes) {
    node.hasVertexAlpha = false;
    const material = node.material;
    if (!(material instanceof PBRMaterial)) continue;
    const colorHex = tintColorForRole(unprefixedName(material.name), loadout);
    if (!colorHex) continue;
    if (resolveTintedMaterial) {
      node.material = resolveTintedMaterial(material, colorHex);
      continue;
    }
    let color = linearCache?.get(colorHex);
    if (!color) {
      color = Color3.FromHexString(colorHex).toLinearSpace();
      linearCache?.set(colorHex, color);
    }
    material.albedoColor = color;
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
  const body = bodyContainer.instantiateModelsToScene(prefix, false, { doNotInstantiate: true });
  const bodyRoot = body.rootNodes[0];
  const skeleton = body.skeletons[0];
  const extras: InstantiatedEntries[] = [];
  if (bodyRoot && skeleton) {
    bodyRoot.parent = root;
    for (const container of partContainers) {
      const entries = container.instantiateModelsToScene(prefix, false, { doNotInstantiate: true });
      const partMeshes = meshesOf(entries);
      if (attachPart(entries, skeleton, bodyRoot as TransformNode)) {
        prepareKitMeshes(partMeshes, loadout, assets.resolveTintedMaterial);
        extras.push(entries);
      } else {
        entries.dispose();
      }
    }
    hideCoveredRegions(bodyRoot as TransformNode, loadout);
  }
  prepareKitMeshes(meshesOf(body), loadout, assets.resolveTintedMaterial);
  const clips = clipsFor(body, animations, name);
  const cadence = animations ? KIT_CLIP_CADENCE : TRIPO_OWN_RIG_CLIP_CADENCE;
  const engine = assets.scene.getEngine();
  const play = createClipPlayer({
    clips,
    allowOwnFallback: !animations,
    cadence,
    frameMs: () => engine.getDeltaTime(),
  });

  return {
    root,
    play,
    cadence,
    dispose: () => {
      for (const group of clips.values()) group.dispose();
      for (const entries of extras) entries.dispose();
      body.dispose();
      root.dispose(false, false);
    },
  };
}
