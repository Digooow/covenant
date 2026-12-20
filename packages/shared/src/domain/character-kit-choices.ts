import type {
  CharacterHairColor,
  CharacterHairStyle,
  CharacterOutfitStyle,
  CharacterSkinTone,
} from './character-presets';
import type { CharacterKitClip } from './character-kit';
import choicesData from './data/character-kit-choices.data.json';

export const CHARACTER_SKIN_TONE_HEX: Readonly<Record<CharacterSkinTone, string>> =
  choicesData.skinToneHex;
export const CHARACTER_HAIR_COLOR_HEX: Readonly<Record<CharacterHairColor, string>> =
  choicesData.hairColorHex;
export const CHARACTER_SKIN_TONE_LABELS: Readonly<Record<CharacterSkinTone, string>> =
  choicesData.skinToneLabels;
export const CHARACTER_HAIR_COLOR_LABELS: Readonly<Record<CharacterHairColor, string>> =
  choicesData.hairColorLabels;
export const CHARACTER_HAIR_STYLE_LABELS: Readonly<Record<CharacterHairStyle, string>> =
  choicesData.hairStyleLabels;
export const CHARACTER_OUTFIT_STYLE_LABELS: Readonly<Record<CharacterOutfitStyle, string>> =
  choicesData.outfitStyleLabels;
export const CHARACTER_KIT_SHOWCASE_CLIPS: readonly (readonly [CharacterKitClip, string])[] =
  choicesData.showcaseClips.map(([clip, label]) => [clip as CharacterKitClip, label ?? '']);

export function cycleCharacterChoice<T>(options: readonly T[], current: T, step: number): T {
  const index = options.indexOf(current);
  const next = (index + step + options.length) % options.length;
  return options[next] ?? current;
}
