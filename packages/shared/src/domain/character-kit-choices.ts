import type {
  CharacterHairColor,
  CharacterHairStyle,
  CharacterOutfitStyle,
  CharacterSkinTone,
} from './character-presets';
import type { CharacterKitClip } from './character-kit';

export const CHARACTER_SKIN_TONE_HEX: Readonly<Record<CharacterSkinTone, string>> = {
  porcelain: '#f1c9a5',
  sand: '#e0a878',
  ochre: '#c98b5b',
  bronze: '#a56a3f',
  umber: '#7a4a2c',
  ebony: '#4e2e1d',
};

export const CHARACTER_HAIR_COLOR_HEX: Readonly<Record<CharacterHairColor, string>> = {
  obsidian: '#2d150f',
  chestnut: '#8b5a34',
  copper: '#d98a2b',
  wheat: '#e6c277',
  ash: '#aea99d',
  indigo: '#3a419a',
};

export const CHARACTER_SKIN_TONE_LABELS: Readonly<Record<CharacterSkinTone, string>> = {
  porcelain: 'Porcelana',
  sand: 'Areia',
  ochre: 'Ocre',
  bronze: 'Bronze',
  umber: 'Terra',
  ebony: 'Ébano',
};

export const CHARACTER_HAIR_COLOR_LABELS: Readonly<Record<CharacterHairColor, string>> = {
  obsidian: 'Obsidiana',
  chestnut: 'Castanho',
  copper: 'Cobre',
  wheat: 'Trigo',
  ash: 'Cinza',
  indigo: 'Índigo',
};

export const CHARACTER_HAIR_STYLE_LABELS: Readonly<Record<CharacterHairStyle, string>> = {
  short: 'Curto',
  long: 'Longo',
  braid: 'Coque',
  curly: 'Solto',
  hooded: 'Capuz',
  shaved: 'Raspado',
};

export const CHARACTER_OUTFIT_STYLE_LABELS: Readonly<Record<CharacterOutfitStyle, string>> = {
  tunic: 'Túnica',
  cloak: 'Patrulheiro',
  apron: 'Avental',
  vest: 'Colete',
  original: 'Original do modelo',
};

export const CHARACTER_KIT_SHOWCASE_CLIPS: readonly (readonly [CharacterKitClip, string])[] = [
  ['idle', 'Parado'],
  ['walk', 'Andar'],
  ['run', 'Correr'],
  ['sword_idle', 'Guarda'],
  ['spell_cast', 'Magia'],
];

export function cycleCharacterChoice<T>(options: readonly T[], current: T, step: number): T {
  const index = options.indexOf(current);
  const next = (index + step + options.length) % options.length;
  return options[next] ?? current;
}
