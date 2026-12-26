import characterPresetsData from './data/character-presets.data.json';

export const CHARACTER_NAME_MIN_LENGTH = 3;
export const CHARACTER_NAME_MAX_LENGTH = 24;
export const CHARACTER_BASE_ATTRIBUTE = 5;
export const CHARACTER_INITIAL_ATTRIBUTE_POOL = 10;
export const CHARACTER_MAX_SINGLE_ALLOCATION_BATCH = 100;
export const CHARACTER_MAX_PER_ACCOUNT = 5;
export const CHARACTER_LIST_DEFAULT_LIMIT = 10;
export const CHARACTER_LIST_MAX_LIMIT = 20;

export const CHARACTER_ATTRIBUTE_KEYS = [
  'physique',
  'dexterity',
  'stamina',
  'magic',
  'perception',
  'willpower',
  'handling',
] as const;

export type CharacterAttributeKey = (typeof CHARACTER_ATTRIBUTE_KEYS)[number];
export type CharacterAttributes = Record<CharacterAttributeKey, number>;
export type CharacterAttributeAllocation = Record<CharacterAttributeKey, number>;

export interface CharacterAttributeMeta {
  readonly key: CharacterAttributeKey;
  readonly label: string;
  readonly shortLabel: string;
  readonly subtitle: string;
  readonly mechanicalImpact: string;
}

const CHARACTER_ATTRIBUTE_RAW: readonly string[] = characterPresetsData.attributes;

export const CHARACTER_ATTRIBUTES_META: readonly CharacterAttributeMeta[] =
  CHARACTER_ATTRIBUTE_RAW.map((raw) => {
    const [key, label, shortLabel, subtitle, mechanicalImpact] = raw.split('|') as [
      CharacterAttributeKey,
      string,
      string,
      string,
      string,
    ];
    return { key, label, shortLabel, subtitle, mechanicalImpact };
  });

export const CHARACTER_BODY_MODELS = ['male', 'female'] as const;
export type CharacterBodyModel = (typeof CHARACTER_BODY_MODELS)[number];

export interface CharacterBodyModelMeta {
  readonly key: CharacterBodyModel;
  readonly label: string;
  readonly subtitle: string;
  readonly modelUrl: string;
}

const MALE_BODY_MODEL: CharacterBodyModelMeta = {
  key: 'male',
  label: 'Aventureiro',
  subtitle: 'Modelo 3D Masculino · Quaternius CC0',
  modelUrl: '/assets/models/characters/adventurer-male.glb',
};

const FEMALE_BODY_MODEL: CharacterBodyModelMeta = {
  key: 'female',
  label: 'Aventureira',
  subtitle: 'Modelo 3D Feminino · Quaternius CC0',
  modelUrl: '/assets/models/characters/adventurer-female.glb',
};

export const CHARACTER_BODY_MODEL_META: readonly CharacterBodyModelMeta[] = [
  MALE_BODY_MODEL,
  FEMALE_BODY_MODEL,
] as const;

export function getCharacterBodyModelMeta(model: CharacterBodyModel): CharacterBodyModelMeta {
  return model === 'female' ? FEMALE_BODY_MODEL : MALE_BODY_MODEL;
}

export const CHARACTER_SKIN_TONES = [
  'porcelain',
  'sand',
  'ochre',
  'bronze',
  'umber',
  'ebony',
] as const;
export type CharacterSkinTone = (typeof CHARACTER_SKIN_TONES)[number];

export const CHARACTER_HAIR_STYLES = [
  'short',
  'long',
  'braid',
  'curly',
  'hooded',
  'shaved',
] as const;
export type CharacterHairStyle = (typeof CHARACTER_HAIR_STYLES)[number];

export const CHARACTER_HAIR_COLORS = [
  'obsidian',
  'chestnut',
  'copper',
  'wheat',
  'ash',
  'indigo',
] as const;
export type CharacterHairColor = (typeof CHARACTER_HAIR_COLORS)[number];

export const CHARACTER_KIT_OUTFIT_STYLES = ['tunic', 'cloak', 'apron', 'vest'] as const;
/** `original` = a roupa que veio no próprio herói pronto (só existe com herói escolhido). */
export const CHARACTER_OUTFIT_STYLES = [...CHARACTER_KIT_OUTFIT_STYLES, 'original'] as const;
export type CharacterOutfitStyle = (typeof CHARACTER_OUTFIT_STYLES)[number];

export const CHARACTER_OUTFIT_COLORS = [
  'forest',
  'slate',
  'crimson',
  'ochre',
  'cobalt',
  'linen',
] as const;

export const CHARACTER_PRESENCE_MODES = [
  'ONLINE',
  'OFFLINE_ROUTINE',
  'OFFLINE_SHOP',
  'OFFLINE_GUARD',
] as const;
export type CharacterPresenceMode = (typeof CHARACTER_PRESENCE_MODES)[number];

export const CHARACTER_ORIGIN_KEYS = ['settler', 'harbor', 'highlands'] as const;
export type CharacterOriginKey = (typeof CHARACTER_ORIGIN_KEYS)[number];

export interface CharacterStarterItem {
  readonly key: string;
  readonly name: string;
  readonly category: 'outfit' | 'survival' | 'tool';
  readonly quantity: number;
  readonly weightKg: number;
  readonly durabilityMax: number;
}

export interface CharacterOriginSpec {
  readonly key: CharacterOriginKey;
  readonly label: string;
  readonly startingRegionName: string;
  readonly summary: string;
  readonly startingHex: { readonly q: number; readonly r: number; readonly z: number };
  readonly starterKit: readonly CharacterStarterItem[];
}

const SHARED_SURVIVAL_KIT: readonly CharacterStarterItem[] =
  characterPresetsData.sharedSurvivalKit as readonly CharacterStarterItem[];

const ORIGIN_SUMMARY_SUFFIX = 'com kit rústico equivalente, sem bônus ou trava de classe.';

function createStarterOutfit(key: string, name: string): CharacterStarterItem {
  return {
    key,
    name,
    category: 'outfit',
    quantity: 1,
    weightKg: 1.2,
    durabilityMax: 60,
  };
}

function createOriginSpec(params: {
  readonly key: CharacterOriginKey;
  readonly label: string;
  readonly startingRegionName: string;
  readonly startDescription: string;
  readonly startingHex: { readonly q: number; readonly r: number; readonly z: number };
  readonly outfitKey: string;
  readonly outfitName: string;
}): CharacterOriginSpec {
  return {
    key: params.key,
    label: params.label,
    startingRegionName: params.startingRegionName,
    summary: `Largada em ${params.startDescription} ${ORIGIN_SUMMARY_SUFFIX}`,
    startingHex: params.startingHex,
    starterKit: [createStarterOutfit(params.outfitKey, params.outfitName), ...SHARED_SURVIVAL_KIT],
  };
}

export const CHARACTER_ORIGINS: readonly CharacterOriginSpec[] = characterPresetsData.origins.map(
  (origin) =>
    createOriginSpec({
      ...origin,
      key: origin.key as CharacterOriginKey,
    }),
);

type AttributeTuple = readonly [number, number, number, number, number, number, number];

function createAttributeAllocation(values: AttributeTuple): Readonly<CharacterAttributeAllocation> {
  const [physique, dexterity, stamina, magic, perception, willpower, handling] = values;
  return { physique, dexterity, stamina, magic, perception, willpower, handling };
}

export const ZERO_ATTRIBUTE_ALLOCATION: Readonly<CharacterAttributeAllocation> =
  createAttributeAllocation([0, 0, 0, 0, 0, 0, 0]);

export interface CharacterInitialPreset {
  readonly key: 'balanced' | 'vanguard' | 'arcanist';
  readonly label: string;
  readonly hint: string;
  readonly allocation: Readonly<CharacterAttributeAllocation>;
}

function toAttributeTuple(values: readonly number[]): AttributeTuple {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0] = values;
  return [a, b, c, d, e, f, g];
}

export const CHARACTER_INITIAL_PRESETS: readonly CharacterInitialPreset[] =
  characterPresetsData.presets.map((preset) => ({
    key: preset.key as CharacterInitialPreset['key'],
    label: preset.label,
    hint: preset.hint,
    allocation: createAttributeAllocation(toAttributeTuple(preset.allocation)),
  }));
