import type { AvatarLocomotion } from '../schemas/world-sync.schemas';
import {
  CHARACTER_HAIR_COLORS,
  CHARACTER_HAIR_STYLES,
  CHARACTER_OUTFIT_STYLES,
  CHARACTER_SKIN_TONES,
  type CharacterBodyModel,
  type CharacterHairColor,
  type CharacterHairStyle,
  type CharacterOutfitStyle,
  type CharacterSkinTone,
} from './character-presets';
import {
  type AtlasCell,
  CHARACTER_EYE_COLOR_ROW,
  CHARACTER_FACE_SHAPE_MORPHS,
  CHARACTER_HAIR_COLOR_ATLAS_CELL,
  CHARACTER_SKIN_TONE_ATLAS_ROW,
  type CharacterFaceLook,
  type CharacterFaceMorphWeights,
  characterFacePieceGroups,
  pickCharacterFace,
} from './character-face';
import { CHARACTER_HAIR_COLOR_HEX, CHARACTER_SKIN_TONE_HEX } from './character-kit-choices';

export const CHARACTER_KIT_BASE_URL = '/assets/game/models/kit';

export const CHARACTER_KIT_LODS = ['studio', 'world'] as const;
export type CharacterKitLod = (typeof CHARACTER_KIT_LODS)[number];

function kitFilePrefix(lod: CharacterKitLod): string {
  return `${CHARACTER_KIT_BASE_URL}/${lod}/chr_kit`;
}

export const CHARACTER_KIT_SLOTS = ['head', 'torso', 'arms', 'legs', 'feet'] as const;
export type CharacterKitSlot = (typeof CHARACTER_KIT_SLOTS)[number];

export const CHARACTER_KIT_OUTFITS = ['peasant', 'ranger'] as const;
export type CharacterKitOutfit = (typeof CHARACTER_KIT_OUTFITS)[number];

export const CHARACTER_KIT_HAIRS = [
  'simpleparted',
  'long',
  'buns',
  'buzzed',
  'buzzedfemale',
  'beard',
] as const;
export type CharacterKitHair = (typeof CHARACTER_KIT_HAIRS)[number];

export const CHARACTER_KIT_CLIPS = [
  'idle',
  'walk',
  'run',
  'sprint',
  'jump_start',
  'jump',
  'jump_land',
  'sword_idle',
  'sword_attack',
  'spell_cast',
  'hit',
  'death',
  'interact',
  'roll',
] as const;
export type CharacterKitClip = (typeof CHARACTER_KIT_CLIPS)[number];

export type CharacterKitEquipment = Readonly<Partial<Record<CharacterKitSlot, CharacterKitOutfit>>>;

export const CHARACTER_FACE_KIT_LODS: readonly CharacterKitLod[] = ['studio'];

export interface CharacterKitFaceLoadout {
  readonly files: readonly string[];
  readonly morphs: CharacterFaceMorphWeights;
  readonly skinRow: number;
  readonly irisRow: number;
  readonly browCell: AtlasCell;
}

export interface CharacterKitLoadout {
  readonly lod: CharacterKitLod;
  readonly face: CharacterKitFaceLoadout | null;
  readonly bodyModel: CharacterBodyModel;
  readonly hair: CharacterKitHair | null;
  readonly equipment: CharacterKitEquipment;
  readonly skinColorHex: string;
  readonly hairColorHex: string;
}

export interface CharacterKitLook extends Partial<CharacterFaceLook> {
  readonly bodyModel: CharacterBodyModel;
  readonly skinTone: CharacterSkinTone;
  readonly hairStyle: CharacterHairStyle;
  readonly hairColor: CharacterHairColor;
  readonly outfitStyle: CharacterOutfitStyle;
}

export const DEFAULT_CHARACTER_KIT_LOOK: CharacterKitLook = {
  bodyModel: 'male',
  skinTone: 'ochre',
  hairStyle: 'short',
  hairColor: 'obsidian',
  outfitStyle: 'tunic',
};

const HAIR_BY_STYLE: Readonly<
  Record<CharacterHairStyle, Readonly<Record<CharacterBodyModel, CharacterKitHair>>>
> = {
  short: { male: 'simpleparted', female: 'buzzedfemale' },
  long: { male: 'long', female: 'long' },
  braid: { male: 'buns', female: 'buns' },
  curly: { male: 'simpleparted', female: 'long' },
  hooded: { male: 'buzzed', female: 'buzzedfemale' },
  shaved: { male: 'buzzed', female: 'buzzedfemale' },
};

const FULL_RANGER: CharacterKitEquipment = {
  head: 'ranger',
  torso: 'ranger',
  arms: 'ranger',
  legs: 'ranger',
  feet: 'ranger',
};

const EQUIPMENT_BY_OUTFIT: Readonly<Record<CharacterOutfitStyle, CharacterKitEquipment>> = {
  tunic: { torso: 'peasant', arms: 'peasant', legs: 'peasant', feet: 'peasant' },
  cloak: { torso: 'ranger', arms: 'ranger', legs: 'ranger', feet: 'ranger' },
  apron: { torso: 'peasant', legs: 'peasant', feet: 'ranger' },
  vest: { torso: 'ranger', legs: 'peasant', feet: 'ranger' },
};

const CLIP_BY_LOCOMOTION: Readonly<Record<AvatarLocomotion, CharacterKitClip>> = {
  idle: 'idle',
  walk: 'walk',
  run: 'run',
  jump: 'jump',
  fall: 'jump',
};

export function characterKitClipFor(locomotion: AvatarLocomotion): CharacterKitClip {
  return CLIP_BY_LOCOMOTION[locomotion];
}

export function characterKitBodyFile(bodyModel: CharacterBodyModel, lod: CharacterKitLod): string {
  return `${kitFilePrefix(lod)}_body_${bodyModel}.glb`;
}

export function characterKitHairFile(
  hair: CharacterKitHair,
  bodyModel: CharacterBodyModel,
  lod: CharacterKitLod,
): string {
  return `${kitFilePrefix(lod)}_hair_${hair}-${bodyModel}.glb`;
}

export function characterKitOutfitFile(
  outfit: CharacterKitOutfit,
  bodyModel: CharacterBodyModel,
  slot: CharacterKitSlot,
  lod: CharacterKitLod,
): string {
  return `${kitFilePrefix(lod)}_outfit_${outfit}-${bodyModel}-${slot}.glb`;
}

export function characterKitFaceFile(
  group: string,
  bodyModel: CharacterBodyModel,
  lod: CharacterKitLod,
): string {
  return `${kitFilePrefix(lod)}_rosto_${group}-${bodyModel}.glb`;
}

function resolveFace(look: CharacterKitLook, lod: CharacterKitLod): CharacterKitFaceLoadout | null {
  if (!CHARACTER_FACE_KIT_LODS.includes(lod)) return null;
  const face = pickCharacterFace(look);
  return {
    files: characterFacePieceGroups(face).map((group) =>
      characterKitFaceFile(group, look.bodyModel, lod),
    ),
    morphs: CHARACTER_FACE_SHAPE_MORPHS[face.faceShape],
    skinRow: CHARACTER_SKIN_TONE_ATLAS_ROW[look.skinTone],
    irisRow: CHARACTER_EYE_COLOR_ROW[face.eyeColor],
    browCell: CHARACTER_HAIR_COLOR_ATLAS_CELL[look.hairColor],
  };
}

export function characterKitAnimationFile(): string {
  return `${CHARACTER_KIT_BASE_URL}/chr_kit_animations_base.glb`;
}

export interface CharacterKitPartFile {
  readonly slot: CharacterKitSlot | 'hair';
  readonly url: string;
}

export function characterKitPartFiles(loadout: CharacterKitLoadout): CharacterKitPartFile[] {
  const parts: CharacterKitPartFile[] = [];
  for (const slot of CHARACTER_KIT_SLOTS) {
    const outfit = loadout.equipment[slot];
    if (outfit)
      parts.push({
        slot,
        url: characterKitOutfitFile(outfit, loadout.bodyModel, slot, loadout.lod),
      });
  }
  if (loadout.hair && !loadout.equipment.head) {
    const url = characterKitHairFile(loadout.hair, loadout.bodyModel, loadout.lod);
    parts.push({ slot: 'hair', url });
  }
  return parts;
}

export function resolveCharacterKitLoadout(
  look: CharacterKitLook,
  lod: CharacterKitLod,
): CharacterKitLoadout {
  const hooded = look.hairStyle === 'hooded';
  return {
    lod,
    face: resolveFace(look, lod),
    bodyModel: look.bodyModel,
    hair: HAIR_BY_STYLE[look.hairStyle][look.bodyModel],
    equipment: hooded ? FULL_RANGER : EQUIPMENT_BY_OUTFIT[look.outfitStyle],
    skinColorHex: CHARACTER_SKIN_TONE_HEX[look.skinTone],
    hairColorHex: CHARACTER_HAIR_COLOR_HEX[look.hairColor],
  };
}

/** Chave estável de um visual: muda sempre que algo visível do personagem muda. */
export function characterKitLookKey(look: CharacterKitLook): string {
  const face = pickCharacterFace(look);
  return [
    look.bodyModel,
    look.skinTone,
    look.hairStyle,
    look.hairColor,
    look.outfitStyle,
    ...Object.values(face),
  ].join('|');
}

function seededIndex(seed: string, salt: number, size: number): number {
  let hash = salt;
  for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash % size;
}

export function seededCharacterKitLook(seed: string): CharacterKitLook {
  return {
    bodyModel: seededIndex(seed, 1, 2) === 0 ? 'male' : 'female',
    skinTone: CHARACTER_SKIN_TONES[seededIndex(seed, 2, CHARACTER_SKIN_TONES.length)] ?? 'ochre',
    hairStyle: CHARACTER_HAIR_STYLES[seededIndex(seed, 3, CHARACTER_HAIR_STYLES.length)] ?? 'short',
    hairColor:
      CHARACTER_HAIR_COLORS[seededIndex(seed, 4, CHARACTER_HAIR_COLORS.length)] ?? 'obsidian',
    outfitStyle:
      CHARACTER_OUTFIT_STYLES[seededIndex(seed, 5, CHARACTER_OUTFIT_STYLES.length)] ?? 'tunic',
  };
}
