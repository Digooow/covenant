import {
  CHIBI_EYE_COLOR_OPTIONS,
  CHIBI_HAIR_COLOR_OPTIONS,
  CHIBI_OUTFIT_COLOR_OPTIONS,
  CHIBI_SKIN_OPTIONS,
  type ChibiAppearance,
  chibiColorHex,
} from '@covenant/shared';

export const CHIBI_PIVOT_NODES = {
  head: 'chibi_head',
  armL: 'chibi_arm_l',
  armR: 'chibi_arm_r',
  legL: 'chibi_leg_l',
  legR: 'chibi_leg_r',
} as const;

export const CHIBI_TINTED_MATERIALS = {
  skin: 'chibi_skin',
  hair: 'chibi_hair',
  iris: 'chibi_iris',
  outfit: 'chibi_outfit',
} as const;

export const CHIBI_DECAL_PREFIX = 'face_';

const VARIANT_GROUP_RE = /^(face|hair)_([a-z]+)$/;

export function chibiNodeBaseName(instancedName: string): string {
  const separator = instancedName.lastIndexOf(':');
  return separator === -1 ? instancedName : instancedName.slice(separator + 1);
}

export function chibiVariantVisibility(
  nodeBaseName: string,
  appearance: ChibiAppearance,
): boolean | null {
  const match = VARIANT_GROUP_RE.exec(nodeBaseName);
  if (!match) return null;
  const [, slot, style] = match;
  return slot === 'face' ? appearance.faceStyle === style : appearance.hairStyle === style;
}

export function chibiTintHexByMaterial(appearance: ChibiAppearance): ReadonlyMap<string, string> {
  return new Map([
    [CHIBI_TINTED_MATERIALS.skin, chibiColorHex(CHIBI_SKIN_OPTIONS, appearance.skinTone)],
    [CHIBI_TINTED_MATERIALS.hair, chibiColorHex(CHIBI_HAIR_COLOR_OPTIONS, appearance.hairColor)],
    [CHIBI_TINTED_MATERIALS.iris, chibiColorHex(CHIBI_EYE_COLOR_OPTIONS, appearance.eyeColor)],
    [
      CHIBI_TINTED_MATERIALS.outfit,
      chibiColorHex(CHIBI_OUTFIT_COLOR_OPTIONS, appearance.outfitColor),
    ],
  ]);
}

export function hexToRgbUnit(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255];
}
