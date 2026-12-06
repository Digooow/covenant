import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Axis } from '@babylonjs/core/Maths/math.axis';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import {
  CHARACTER_BODY_MODELS,
  type CharacterBodyModel,
  getCharacterBodyModelMeta,
} from '@covenant/shared';
import {
  ADVENTURER_BONES,
  type AdventurerBone,
  adventurerBoneAngles,
  adventurerBoneKey,
} from './adventurer-pose.model';
import type { ChibiPose } from './chibi-pose.model';

export interface AdventurerKit {
  readonly scene: Scene;
  readonly containers: ReadonlyMap<CharacterBodyModel, AssetContainer>;
  readonly dispose: () => void;
}

export interface WorldAvatar {
  readonly root: TransformNode;
  readonly bodyModel: CharacterBodyModel;
  readonly applyPose: (pose: ChibiPose) => void;
  readonly dispose: () => void;
}

export const ADVENTURER_HEIGHT_M = 1.65;

interface BoneRig {
  readonly node: TransformNode;
  readonly base: Quaternion;
  readonly axis: Vector3;
}

const LATERAL_AXIS = Axis.X;

const RELAXED_ARM_RAD = -1.22;

export async function loadAdventurerKit(scene: Scene): Promise<AdventurerKit> {
  const entries = await Promise.all(
    CHARACTER_BODY_MODELS.map(
      async (model) =>
        [
          model,
          await LoadAssetContainerAsync(getCharacterBodyModelMeta(model).modelUrl, scene, {
            pluginExtension: '.glb',
          }),
        ] as const,
    ),
  );
  const containers = new Map(entries);
  return {
    scene,
    containers,
    dispose: () => {
      for (const container of containers.values()) container.dispose();
    },
  };
}

function relaxIntoRestPose(nodes: ReadonlyMap<string, TransformNode>): void {
  for (const side of ['L', 'R']) {
    const arm = nodes.get(`UpperArm${side}`);
    if (!arm) continue;
    const base = arm.rotationQuaternion ?? Quaternion.FromEulerVector(arm.rotation);
    arm.rotationQuaternion = base.multiply(Quaternion.RotationAxis(Axis.X, RELAXED_ARM_RAD));
  }
}

function lateralAxisInBoneSpace(node: TransformNode): Vector3 {
  node.computeWorldMatrix(true);
  const worldRotation = new Quaternion();
  node.getWorldMatrix().decompose(undefined, worldRotation);
  return LATERAL_AXIS.applyRotationQuaternion(Quaternion.Inverse(worldRotation)).normalize();
}

function collectBoneRigs(
  model: TransformNode,
  nodes: ReadonlyMap<string, TransformNode>,
): Map<AdventurerBone, BoneRig> {
  for (const node of model.getDescendants(false)) {
    if (node instanceof TransformNode) node.computeWorldMatrix(true);
  }
  const rigs = new Map<AdventurerBone, BoneRig>();
  for (const bone of ADVENTURER_BONES) {
    const node = nodes.get(adventurerBoneKey(bone));
    if (!node) continue;
    const base = (node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation)).clone();
    rigs.set(bone, { node, base, axis: lateralAxisInBoneSpace(node) });
  }
  return rigs;
}

function fitToHeight(model: TransformNode): void {
  model.computeWorldMatrix(true);
  const { min, max } = model.getHierarchyBoundingVectors(true);
  const height = max.y - min.y;
  if (height <= 0) return;
  const scale = ADVENTURER_HEIGHT_M / height;
  model.scaling.scaleInPlace(scale);
  model.position.y = -min.y * scale;
}

export function createAdventurerAvatar(
  kit: AdventurerKit,
  name: string,
  bodyModel: CharacterBodyModel,
): WorldAvatar {
  const root = new TransformNode(`${name}-root`, kit.scene);
  const model = new TransformNode(`${name}-model`, kit.scene);
  model.parent = root;
  const container = kit.containers.get(bodyModel) ?? kit.containers.values().next().value;
  const entries = container?.instantiateModelsToScene((source) => `${name}:${source}`, false, {
    doNotInstantiate: true,
  });
  const nodes = new Map<string, TransformNode>();
  for (const top of entries?.rootNodes ?? []) {
    top.parent = model;
    for (const node of top.getDescendants(false)) {
      if (node instanceof TransformNode) nodes.set(adventurerBoneKey(node.name), node);
    }
  }
  fitToHeight(model);
  relaxIntoRestPose(nodes);
  const rigs = collectBoneRigs(model, nodes);
  const baseY = model.position.y;

  return {
    root,
    bodyModel,
    applyPose: (pose) => {
      model.position.y = baseY + pose.bodyBobM;
      const angles = adventurerBoneAngles(pose);
      for (const [bone, rig] of rigs) {
        const angle = angles[bone] ?? 0;
        rig.node.rotationQuaternion = rig.base.multiply(Quaternion.RotationAxis(rig.axis, angle));
      }
    },
    dispose: () => {
      entries?.dispose();
      root.dispose(false, false);
    },
  };
}
