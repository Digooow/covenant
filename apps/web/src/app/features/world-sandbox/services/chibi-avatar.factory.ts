import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { ChibiAppearance } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import {
  CHIBI_DECAL_PREFIX,
  CHIBI_PIVOT_NODES,
  chibiNodeBaseName,
  chibiTintHexByMaterial,
  chibiVariantVisibility,
  hexToRgbUnit,
} from './chibi-appearance.model';
import { type ChibiModelKit, instantiateChibiModel, sourceMaterialOf } from './chibi-model-kit';
import type { ChibiPose } from './chibi-pose.model';

export interface ChibiAvatar {
  readonly root: TransformNode;
  readonly applyPose: (pose: ChibiPose) => void;
  readonly applyAppearance: (appearance: ChibiAppearance) => void;
  readonly dispose: () => void;
}

const OUTLINE_COLOR = color3FromHexInt(0x16121c);
const OUTLINE_WIDTH = 0.012;
const EMISSIVE_LIFT = 0.16;
const SPECULAR_TINT = color3FromHexInt(0x151922);
const UNTINTED_MATERIAL = 'chibi_untinted';

type PivotKey = keyof typeof CHIBI_PIVOT_NODES;

function paintMaterial(material: StandardMaterial, color: Color3): void {
  material.diffuseColor = color;
  material.emissiveColor = color.scale(EMISSIVE_LIFT);
}

function createAvatarMaterials(scene: Scene, name: string, meshes: readonly AbstractMesh[]) {
  const materials = new Map<string, StandardMaterial>();
  for (const mesh of meshes) {
    const source = sourceMaterialOf(mesh);
    const key = source?.name ?? UNTINTED_MATERIAL;
    let material = materials.get(key);
    if (!material) {
      material = new StandardMaterial(`${name}-${key}`, scene);
      material.specularColor = SPECULAR_TINT;
      paintMaterial(material, source?.albedoColor.toGammaSpace() ?? Color3.Gray());
      materials.set(key, material);
    }
    mesh.material = material;
    const isDecal = chibiNodeBaseName(mesh.name).startsWith(CHIBI_DECAL_PREFIX);
    mesh.renderOutline = !isDecal;
    mesh.outlineColor = OUTLINE_COLOR;
    mesh.outlineWidth = OUTLINE_WIDTH;
    mesh.isPickable = false;
  }
  return materials;
}

function resolvePivots(nodes: ReadonlyMap<string, TransformNode>) {
  const pivots = {} as Record<PivotKey, TransformNode | null>;
  for (const [key, nodeName] of Object.entries(CHIBI_PIVOT_NODES) as [PivotKey, string][]) {
    const node = nodes.get(nodeName) ?? null;
    if (node) node.rotationQuaternion = null;
    pivots[key] = node;
  }
  return pivots;
}

export function createChibiAvatar(
  kit: ChibiModelKit,
  name: string,
  appearance: ChibiAppearance,
): ChibiAvatar {
  const root = new TransformNode(`${name}-root`, kit.scene);
  const rig = new TransformNode(`${name}-rig`, kit.scene);
  rig.parent = root;
  const model = instantiateChibiModel(kit, name);
  model.root.parent = rig;
  const materials = createAvatarMaterials(kit.scene, name, model.meshes);
  const pivots = resolvePivots(model.nodes);

  const applyAppearance = (next: ChibiAppearance) => {
    for (const [baseName, node] of model.nodes) {
      const visible = chibiVariantVisibility(baseName, next);
      if (visible !== null) node.setEnabled(visible);
    }
    for (const [materialName, hex] of chibiTintHexByMaterial(next)) {
      const material = materials.get(materialName);
      if (material) paintMaterial(material, Color3.FromArray([...hexToRgbUnit(hex)]));
    }
  };
  applyAppearance(appearance);

  return {
    root,
    applyAppearance,
    applyPose: (pose) => {
      rig.position.y = pose.bodyBobM;
      rig.scaling.y = pose.squashY;
      if (pivots.head) pivots.head.rotation.x = pose.headTiltRad;
      if (pivots.armL) pivots.armL.rotation.x = pose.limbSwingRad;
      if (pivots.armR) pivots.armR.rotation.x = -pose.limbSwingRad;
      if (pivots.legL) pivots.legL.rotation.x = -pose.limbSwingRad;
      if (pivots.legR) pivots.legR.rotation.x = pose.limbSwingRad;
    },
    dispose: () => {
      root.dispose(false, false);
      for (const material of materials.values()) material.dispose();
    },
  };
}
