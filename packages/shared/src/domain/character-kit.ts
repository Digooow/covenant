import type { AvatarLocomotion } from '../schemas/world-sync.schemas';
import {
  CHARACTER_HAIR_COLORS,
  CHARACTER_HAIR_STYLES,
  CHARACTER_KIT_OUTFIT_STYLES,
  CHARACTER_OUTFIT_STYLES,
  CHARACTER_SKIN_TONES,
  type CharacterBodyModel,
  type CharacterHairColor,
  type CharacterHairStyle,
  type CharacterOutfitStyle,
  type CharacterSkinTone,
} from './character-presets';
import {
  CHARACTER_HERO_BASE_URL,
  type CharacterHeroMeta,
  type CharacterHeroModel,
  characterHeroFile,
  characterHeroMeta,
} from './character-hero';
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

export interface CharacterKitLoadout {
  readonly lod: CharacterKitLod;
  /** Herói pronto (modelo inteiro): quando presente, substitui corpo, roupas e cabelo do kit. */
  readonly heroModel: CharacterHeroModel | null;
  /** O arquivo do corpo traz o próprio esqueleto e as próprias animações (herói do Tripo). */
  readonly ownAnimations: boolean;
  readonly bodyModel: CharacterBodyModel;
  readonly hair: CharacterKitHair | null;
  readonly equipment: CharacterKitEquipment;
  readonly skinColorHex: string;
  readonly hairColorHex: string;
}

export interface CharacterKitLook {
  readonly bodyModel: CharacterBodyModel;
  readonly skinTone: CharacterSkinTone;
  readonly hairStyle: CharacterHairStyle;
  readonly hairColor: CharacterHairColor;
  readonly outfitStyle: CharacterOutfitStyle;
  readonly heroModel?: CharacterHeroModel | null;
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
  original: {},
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

/** Arquivo do corpo: o herói pronto, se escolhido, ou o corpo-base do kit. */
export function characterKitLoadoutBodyFile(loadout: CharacterKitLoadout): string {
  if (loadout.heroModel) return characterHeroFile(loadout.heroModel);
  return characterKitBodyFile(loadout.bodyModel, loadout.lod);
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

/** Cabelo do kit já encaixado na cabeça do herói pronto (mesmo esqueleto, mesma cor trocável). */
export function characterHeroHairFile(model: CharacterHeroModel, hair: CharacterKitHair): string {
  return `${CHARACTER_HERO_BASE_URL}/chr_heroi_${model}_cabelo_${hair}.glb`;
}

export function characterKitOutfitFile(
  outfit: CharacterKitOutfit,
  bodyModel: CharacterBodyModel,
  slot: CharacterKitSlot,
  lod: CharacterKitLod,
): string {
  return `${kitFilePrefix(lod)}_outfit_${outfit}-${bodyModel}-${slot}.glb`;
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
    const url = loadout.heroModel
      ? characterHeroHairFile(loadout.heroModel, loadout.hair)
      : characterKitHairFile(loadout.hair, loadout.bodyModel, loadout.lod);
    parts.push({ slot: 'hair', url });
  }
  return parts;
}

function kitEquipmentFor(look: CharacterKitLook): CharacterKitEquipment {
  if (look.outfitStyle === 'original') return EQUIPMENT_BY_OUTFIT.original;
  if (look.hairStyle === 'hooded') return FULL_RANGER;
  return EQUIPMENT_BY_OUTFIT[look.outfitStyle];
}

/** O herói mantém o próprio rosto: capuz e elmo do kit trocariam a cabeça inteira. */
function heroEquipment({ torso, arms, legs, feet }: CharacterKitEquipment): CharacterKitEquipment {
  return { torso, arms, legs, feet };
}

function equipmentFor(look: CharacterKitLook, hero: CharacterHeroMeta | undefined) {
  if (!hero) return kitEquipmentFor(look);
  return hero.ownRig ? EQUIPMENT_BY_OUTFIT.original : heroEquipment(kitEquipmentFor(look));
}

export function resolveCharacterKitLoadout(
  look: CharacterKitLook,
  lod: CharacterKitLod,
): CharacterKitLoadout {
  const heroModel = look.heroModel ?? null;
  const hero = characterHeroMeta(heroModel);
  const bodyModel = hero?.bodyModel ?? look.bodyModel;
  const ownAnimations = hero?.ownRig ?? false;
  return {
    lod,
    heroModel,
    ownAnimations,
    bodyModel,
    hair: hero?.ownHair || ownAnimations ? null : HAIR_BY_STYLE[look.hairStyle][bodyModel],
    equipment: equipmentFor(look, hero),
    skinColorHex: CHARACTER_SKIN_TONE_HEX[look.skinTone],
    hairColorHex: CHARACTER_HAIR_COLOR_HEX[look.hairColor],
  };
}

/** Chave estável de um visual: muda sempre que algo visível do personagem muda. */
export function characterKitLookKey(look: CharacterKitLook): string {
  return [
    look.heroModel ?? 'kit',
    look.bodyModel,
    look.skinTone,
    look.hairStyle,
    look.hairColor,
    look.outfitStyle,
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
      CHARACTER_KIT_OUTFIT_STYLES[seededIndex(seed, 5, CHARACTER_KIT_OUTFIT_STYLES.length)] ??
      'tunic',
  };
}

/** O herói com esqueleto próprio não aceita peças do kit: só a roupa do modelo. */
const HERO_OWN_RIG_OUTFITS: readonly CharacterOutfitStyle[] = ['original'];

/** Trajes que o seletor oferece: o herói pronto também pode ficar com a roupa original. */
export function characterOutfitChoices(
  heroModel: CharacterHeroModel | null | undefined,
): readonly CharacterOutfitStyle[] {
  if (!heroModel) return CHARACTER_KIT_OUTFIT_STYLES;
  return characterHeroMeta(heroModel)?.ownRig ? HERO_OWN_RIG_OUTFITS : CHARACTER_OUTFIT_STYLES;
}

/** Traje ao trocar de modelo: herói começa com a roupa dele; o kit não tem roupa original. */
export function outfitForModelChange(
  current: CharacterOutfitStyle,
  heroModel: CharacterHeroModel | null,
): CharacterOutfitStyle {
  if (heroModel) return 'original';
  return current === 'original' ? 'tunic' : current;
}
