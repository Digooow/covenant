import * as z from 'zod';
import {
  CHARACTER_EYE_COLORS,
  CHARACTER_FACE_STYLES,
  CHARACTER_HAIR_COLORS,
  CHARACTER_HAIR_STYLES,
  CHARACTER_OUTFIT_COLORS,
  CHARACTER_SKIN_TONES,
  type CharacterEyeColor,
  type CharacterFaceStyle,
  type CharacterHairColor,
  type CharacterHairStyle,
  type CharacterOutfitColor,
  type CharacterSkinTone,
} from './character-presets';

export const CHIBI_MODEL_KIT_URL = '/assets/game/models/chr_chibi_modular-kit.glb';

export const ChibiAppearanceSchema = z
  .object({
    faceStyle: z.enum(CHARACTER_FACE_STYLES),
    hairStyle: z.enum(CHARACTER_HAIR_STYLES),
    skinTone: z.enum(CHARACTER_SKIN_TONES),
    hairColor: z.enum(CHARACTER_HAIR_COLORS),
    eyeColor: z.enum(CHARACTER_EYE_COLORS),
    outfitColor: z.enum(CHARACTER_OUTFIT_COLORS),
  })
  .strict();

export type ChibiAppearance = z.infer<typeof ChibiAppearanceSchema>;

export const DEFAULT_CHIBI_APPEARANCE: ChibiAppearance = {
  faceStyle: 'bright',
  hairStyle: 'short',
  skinTone: 'ochre',
  hairColor: 'obsidian',
  eyeColor: 'sapphire',
  outfitColor: 'forest',
};

export interface ChibiAppearanceOption<Key extends string> {
  readonly key: Key;
  readonly label: string;
}

export interface ChibiColorOption<Key extends string> extends ChibiAppearanceOption<Key> {
  readonly hex: string;
}

function parseOptions<Key extends string>(
  keys: readonly Key[],
  rows: readonly string[],
): readonly ChibiAppearanceOption<Key>[] {
  return keys.map((key, index) => ({ key, label: rows[index] ?? key }));
}

function parseColorOptions<Key extends string>(
  keys: readonly Key[],
  rows: readonly string[],
): readonly ChibiColorOption<Key>[] {
  return keys.map((key, index) => {
    const [label = key, hex = '#16121c'] = (rows[index] ?? '').split('|');
    return { key, label, hex };
  });
}

export const CHIBI_FACE_OPTIONS = parseOptions<CharacterFaceStyle>(CHARACTER_FACE_STYLES, [
  'Radiante',
  'Sereno',
  'Alegre',
  'Determinado',
]);

export const CHIBI_HAIR_OPTIONS = parseOptions<CharacterHairStyle>(CHARACTER_HAIR_STYLES, [
  'Curto',
  'Longo',
  'Trança',
  'Cacheado',
  'Capuz',
  'Raspado',
]);

export const CHIBI_SKIN_OPTIONS = parseColorOptions<CharacterSkinTone>(CHARACTER_SKIN_TONES, [
  'Porcelana|#f1c9a5',
  'Areia|#e0a878',
  'Ocre|#c98b5b',
  'Bronze|#a56a3f',
  'Terra|#7a4a2c',
  'Ébano|#4e2e1d',
]);

export const CHIBI_HAIR_COLOR_OPTIONS = parseColorOptions<CharacterHairColor>(
  CHARACTER_HAIR_COLORS,
  [
    'Obsidiana|#2a354d',
    'Castanho|#8b5a34',
    'Cobre|#a6501b',
    'Trigo|#e6c277',
    'Cinza|#aea99d',
    'Índigo|#3a419a',
  ],
);

export const CHIBI_EYE_COLOR_OPTIONS = parseColorOptions<CharacterEyeColor>(CHARACTER_EYE_COLORS, [
  'Safira|#3b7dd8',
  'Esmeralda|#3fa66b',
  'Âmbar|#d98a2b',
  'Avelã|#8b5a34',
  'Ametista|#8f5cd6',
]);

export const CHIBI_OUTFIT_COLOR_OPTIONS = parseColorOptions<CharacterOutfitColor>(
  CHARACTER_OUTFIT_COLORS,
  [
    'Floresta|#3fa66b',
    'Ardósia|#3f4756',
    'Carmim|#c83e3b',
    'Ocre|#d98a2b',
    'Cobalto|#3b7dd8',
    'Linho|#cfc2a3',
  ],
);

export function chibiColorHex<Key extends string>(
  options: readonly ChibiColorOption<Key>[],
  key: Key,
): string {
  return options.find((option) => option.key === key)?.hex ?? '#16121c';
}

export interface ChibiAppearanceSource {
  readonly faceStyle?: CharacterFaceStyle;
  readonly hairStyle?: CharacterHairStyle;
  readonly skinTone?: CharacterSkinTone;
  readonly hairColor?: CharacterHairColor;
  readonly eyeColor?: CharacterEyeColor;
  readonly outfitColor?: CharacterOutfitColor;
}

export function resolveChibiAppearance(source?: ChibiAppearanceSource | null): ChibiAppearance {
  return {
    faceStyle: source?.faceStyle ?? DEFAULT_CHIBI_APPEARANCE.faceStyle,
    hairStyle: source?.hairStyle ?? DEFAULT_CHIBI_APPEARANCE.hairStyle,
    skinTone: source?.skinTone ?? DEFAULT_CHIBI_APPEARANCE.skinTone,
    hairColor: source?.hairColor ?? DEFAULT_CHIBI_APPEARANCE.hairColor,
    eyeColor: source?.eyeColor ?? DEFAULT_CHIBI_APPEARANCE.eyeColor,
    outfitColor: source?.outfitColor ?? DEFAULT_CHIBI_APPEARANCE.outfitColor,
  };
}

function hashSeed(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash;
}

function pickBy<Key>(keys: readonly Key[], hash: number, salt: number): Key {
  const index = ((hash >>> salt) ^ (hash * (salt + 1))) >>> 0;
  return keys[index % keys.length] as Key;
}

export function seededChibiAppearance(seed: string): ChibiAppearance {
  const hash = hashSeed(seed);
  return {
    faceStyle: pickBy(CHARACTER_FACE_STYLES, hash, 0),
    hairStyle: pickBy(CHARACTER_HAIR_STYLES, hash, 3),
    skinTone: pickBy(CHARACTER_SKIN_TONES, hash, 6),
    hairColor: pickBy(CHARACTER_HAIR_COLORS, hash, 9),
    eyeColor: pickBy(CHARACTER_EYE_COLORS, hash, 12),
    outfitColor: pickBy(CHARACTER_OUTFIT_COLORS, hash, 15),
  };
}
