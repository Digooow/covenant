import { CHARACTER_BODY_MODELS, type CharacterBodyModel } from '@covenant/shared';
import type { ChibiPose } from './chibi-pose.model';

export const ADVENTURER_BONES = [
  'Hips',
  'Chest',
  'Head',
  'UpperArm.L',
  'UpperArm.R',
  'LowerArm.L',
  'LowerArm.R',
  'UpperLeg.L',
  'UpperLeg.R',
  'LowerLeg.L',
  'LowerLeg.R',
] as const;

export type AdventurerBone = (typeof ADVENTURER_BONES)[number];

export type AdventurerBoneAngles = Readonly<Partial<Record<AdventurerBone, number>>>;

const LEG_SWING_FACTOR = 0.8;
const ARM_SWING_FACTOR = 0.7;
const KNEE_BEND_FACTOR = 1.1;
const ELBOW_BEND_BASE_RAD = 0.25;
const ELBOW_BEND_SWING_FACTOR = 0.35;
const CHEST_LEAN_FACTOR = -0.18;

export function adventurerBoneAngles(pose: ChibiPose): AdventurerBoneAngles {
  const swing = pose.limbSwingRad * LEG_SWING_FACTOR;
  const elbow = ELBOW_BEND_BASE_RAD + Math.abs(swing) * ELBOW_BEND_SWING_FACTOR;
  return {
    Head: pose.headTiltRad,
    Chest: Math.abs(swing) * CHEST_LEAN_FACTOR,
    'UpperLeg.L': -swing,
    'UpperLeg.R': swing,
    'LowerLeg.L': Math.max(0, swing) * KNEE_BEND_FACTOR,
    'LowerLeg.R': Math.max(0, -swing) * KNEE_BEND_FACTOR,
    'UpperArm.L': pose.limbSwingRad * ARM_SWING_FACTOR,
    'UpperArm.R': -pose.limbSwingRad * ARM_SWING_FACTOR,
    'LowerArm.L': elbow,
    'LowerArm.R': elbow,
  };
}

export function adventurerBoneKey(nodeName: string): string {
  const separator = nodeName.lastIndexOf(':');
  const baseName = separator === -1 ? nodeName : nodeName.slice(separator + 1);
  return baseName.replaceAll('.', '');
}

export function seededBodyModel(seed: string): CharacterBodyModel {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return CHARACTER_BODY_MODELS[hash % CHARACTER_BODY_MODELS.length] ?? 'male';
}
