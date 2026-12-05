import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import type { ChibiPose } from './chibi-pose.model';

export interface ChibiPalette {
  readonly skin: number;
  readonly outfit: number;
  readonly accent: number;
}

export const LOCAL_CHIBI_PALETTE: ChibiPalette = {
  skin: 0xf6c9a8,
  outfit: 0x22c55e,
  accent: 0xfacc15,
};

const REMOTE_OUTFITS = [0x3b82f6, 0xec4899, 0xf97316, 0x8b5cf6, 0x14b8a6, 0xef4444] as const;

/** Paleta determinística por conta para diferenciar avatares remotos sem assets. */
export function remoteChibiPalette(accountId: string): ChibiPalette {
  let hash = 0;
  for (const char of accountId) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const outfit = REMOTE_OUTFITS[hash % REMOTE_OUTFITS.length] ?? REMOTE_OUTFITS[0];
  return { skin: 0xf1d2b6, outfit, accent: 0xfef08a };
}

export interface ChibiAvatar {
  readonly root: TransformNode;
  readonly applyPose: (pose: ChibiPose) => void;
  readonly dispose: () => void;
}

const LEG_HEIGHT = 0.24;
const BODY_HEIGHT = 0.36;
const HEAD_DIAMETER = 0.48;
const HIP_Y = LEG_HEIGHT;
const SHOULDER_Y = LEG_HEIGHT + BODY_HEIGHT * 0.82;

function material(scene: Scene, name: string, hex: number): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color3FromHexInt(hex);
  mat.specularColor = color3FromHexInt(0x1f2937);
  mat.emissiveColor = color3FromHexInt(hex).scale(0.12);
  return mat;
}

function limb(
  scene: Scene,
  name: string,
  parent: TransformNode,
  pivotX: number,
  pivotY: number,
  height: number,
  mat: StandardMaterial,
) {
  const pivot = new TransformNode(`${name}-pivot`, scene);
  pivot.parent = parent;
  pivot.position.set(pivotX, pivotY, 0);
  const mesh = CreateCapsule(
    name,
    { height, radius: 0.065, tessellation: 8, subdivisions: 1 },
    scene,
  );
  mesh.parent = pivot;
  mesh.position.y = -height / 2;
  mesh.material = mat;
  return pivot;
}

/**
 * Personagem placeholder em proporção chibi (~2,2 cabeças, 1,05 m), com origem nos pés
 * e +Z como frente. Sem rig: a pose é aplicada proceduralmente nos pivôs dos membros.
 */
export function createChibiAvatar(scene: Scene, name: string, palette: ChibiPalette): ChibiAvatar {
  const root = new TransformNode(`${name}-root`, scene);
  const rig = new TransformNode(`${name}-rig`, scene);
  rig.parent = root;
  const skin = material(scene, `${name}-skin`, palette.skin);
  const outfit = material(scene, `${name}-outfit`, palette.outfit);
  const accent = material(scene, `${name}-accent`, palette.accent);
  const eyes = material(scene, `${name}-eyes`, 0x111827);

  const body: Mesh = CreateCapsule(
    `${name}-body`,
    { height: BODY_HEIGHT, radius: 0.17, tessellation: 12 },
    scene,
  );
  body.parent = rig;
  body.position.y = HIP_Y + BODY_HEIGHT / 2;
  body.material = outfit;

  const head = CreateSphere(`${name}-head`, { diameter: HEAD_DIAMETER, segments: 16 }, scene);
  head.parent = rig;
  head.position.y = HIP_Y + BODY_HEIGHT + HEAD_DIAMETER * 0.42;
  head.material = skin;

  for (const side of [-1, 1]) {
    const eye = CreateSphere(`${name}-eye-${side}`, { diameter: 0.07, segments: 8 }, scene);
    eye.parent = head;
    eye.position.set(side * 0.09, 0.02, HEAD_DIAMETER * 0.45);
    eye.scaling.y = 1.4;
    eye.material = eyes;
  }
  const scarf = CreateSphere(
    `${name}-scarf`,
    { diameterX: 0.36, diameterY: 0.08, diameterZ: 0.36, segments: 10 },
    scene,
  );
  scarf.parent = rig;
  scarf.position.y = HIP_Y + BODY_HEIGHT * 0.95;
  scarf.material = accent;

  const armL = limb(scene, `${name}-arm-l`, rig, -0.2, SHOULDER_Y, 0.24, skin);
  const armR = limb(scene, `${name}-arm-r`, rig, 0.2, SHOULDER_Y, 0.24, skin);
  const legL = limb(scene, `${name}-leg-l`, rig, -0.08, HIP_Y, LEG_HEIGHT, outfit);
  const legR = limb(scene, `${name}-leg-r`, rig, 0.08, HIP_Y, LEG_HEIGHT, outfit);

  return {
    root,
    applyPose: (pose) => {
      rig.position.y = pose.bodyBobM;
      rig.scaling.y = pose.squashY;
      head.rotation.x = pose.headTiltRad;
      armL.rotation.x = pose.limbSwingRad;
      armR.rotation.x = -pose.limbSwingRad;
      legL.rotation.x = -pose.limbSwingRad;
      legR.rotation.x = pose.limbSwingRad;
    },
    dispose: () => {
      root.dispose(false, true);
    },
  };
}
