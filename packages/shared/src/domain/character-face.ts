import type { CharacterHairColor, CharacterSkinTone } from './character-presets';

/**
 * Rosto modular do kit humano: uma cabeça com encaixes fixos e peças trocáveis
 * (nariz, boca, olhos, orelhas, sobrancelhas) que servem em qualquer cabeça.
 * As cores vêm do atlas de paleta: pele, íris e sobrancelha só trocam a linha
 * (ou o quadrado) do UV.
 */

export const CHARACTER_FACE_SHAPES = [
  'oval',
  'largo',
  'longo',
  'redondo',
  'quadrado',
  'coracao',
  'marcante',
] as const;
export type CharacterFaceShape = (typeof CHARACTER_FACE_SHAPES)[number];

export const CHARACTER_NOSES = [
  'reto',
  'pequeno',
  'largo',
  'comprido',
  'adunco',
  'arrebitado',
] as const;
export type CharacterNose = (typeof CHARACTER_NOSES)[number];

export const CHARACTER_MOUTHS = ['neutra', 'sorriso', 'triste', 'carnuda', 'fina', 'larga'] as const;
export type CharacterMouth = (typeof CHARACTER_MOUTHS)[number];

export const CHARACTER_EYE_SHAPES = ['amendoa', 'redondo', 'estreito', 'puxado', 'caido'] as const;
export type CharacterEyeShape = (typeof CHARACTER_EYE_SHAPES)[number];

export const CHARACTER_EARS = ['humana', 'pequena', 'grande', 'elfo', 'monstro'] as const;
export type CharacterEar = (typeof CHARACTER_EARS)[number];

export const CHARACTER_BROWS = [
  'natural',
  'grossa',
  'fina',
  'arqueada',
  'brava',
  'nenhuma',
] as const;
export type CharacterBrow = (typeof CHARACTER_BROWS)[number];

export const CHARACTER_EYE_COLORS = [
  'castanho',
  'mel',
  'verde',
  'musgo',
  'azul',
  'cinza',
  'violeta',
  'rubi',
] as const;
export type CharacterEyeColor = (typeof CHARACTER_EYE_COLORS)[number];

export interface CharacterFaceLook {
  readonly faceShape: CharacterFaceShape;
  readonly nose: CharacterNose;
  readonly mouth: CharacterMouth;
  readonly eyeShape: CharacterEyeShape;
  readonly ears: CharacterEar;
  readonly brows: CharacterBrow;
  readonly eyeColor: CharacterEyeColor;
}

export const DEFAULT_CHARACTER_FACE: CharacterFaceLook = {
  faceShape: 'oval',
  nose: 'reto',
  mouth: 'neutra',
  eyeShape: 'amendoa',
  ears: 'humana',
  brows: 'natural',
  eyeColor: 'castanho',
};

export const CHARACTER_FACE_MORPHS = [
  'rosto_largo',
  'rosto_longo',
  'rosto_redondo',
  'rosto_quadrado',
  'rosto_coracao',
  'queixo_forte',
] as const;
export type CharacterFaceMorph = (typeof CHARACTER_FACE_MORPHS)[number];

export type CharacterFaceMorphWeights = Readonly<Partial<Record<CharacterFaceMorph, number>>>;

export const CHARACTER_FACE_SHAPE_MORPHS: Readonly<
  Record<CharacterFaceShape, CharacterFaceMorphWeights>
> = {
  oval: {},
  largo: { rosto_largo: 1 },
  longo: { rosto_longo: 1 },
  redondo: { rosto_redondo: 1, rosto_largo: 0.4 },
  quadrado: { rosto_quadrado: 1 },
  coracao: { rosto_coracao: 1 },
  marcante: { queixo_forte: 1, rosto_quadrado: 0.5 },
};

/** Quadrado do atlas de paleta: linha (família) e coluna (0 sombra, 1 base, 2 luz, 3 pico). */
export type AtlasCell = readonly [row: number, column: number];

export const ATLAS_SKIN_ROWS = [14, 15, 16, 17, 18, 19] as const;

export const CHARACTER_SKIN_TONE_ATLAS_ROW: Readonly<Record<CharacterSkinTone, number>> = {
  porcelain: 14,
  sand: 15,
  ochre: 16,
  bronze: 17,
  umber: 18,
  ebony: 19,
};

export const CHARACTER_HAIR_COLOR_ATLAS_CELL: Readonly<Record<CharacterHairColor, AtlasCell>> = {
  obsidian: [3, 0],
  chestnut: [2, 1],
  copper: [12, 1],
  wheat: [5, 2],
  ash: [1, 2],
  indigo: [10, 0],
};

export const CHARACTER_EYE_COLOR_ROW: Readonly<Record<CharacterEyeColor, number>> = {
  castanho: 3,
  mel: 12,
  verde: 8,
  musgo: 7,
  azul: 10,
  cinza: 4,
  violeta: 13,
  rubi: 11,
};

export const CHARACTER_EYE_COLOR_HEX: Readonly<Record<CharacterEyeColor, string>> = {
  castanho: '#5b4130',
  mel: '#d98a2b',
  verde: '#3fa66b',
  musgo: '#6f8a4b',
  azul: '#3b7dd8',
  cinza: '#3f4756',
  violeta: '#8f5cd6',
  rubi: '#c83e3b',
};

export const CHARACTER_FACE_SHAPE_LABELS: Readonly<Record<CharacterFaceShape, string>> = {
  oval: 'Oval',
  largo: 'Largo',
  longo: 'Longo',
  redondo: 'Redondo',
  quadrado: 'Quadrado',
  coracao: 'Coração',
  marcante: 'Queixo marcante',
};

export const CHARACTER_NOSE_LABELS: Readonly<Record<CharacterNose, string>> = {
  reto: 'Reto',
  pequeno: 'Pequeno',
  largo: 'Largo',
  comprido: 'Comprido',
  adunco: 'Adunco',
  arrebitado: 'Arrebitado',
};

export const CHARACTER_MOUTH_LABELS: Readonly<Record<CharacterMouth, string>> = {
  neutra: 'Neutra',
  sorriso: 'Sorriso',
  triste: 'Triste',
  carnuda: 'Carnuda',
  fina: 'Fina',
  larga: 'Larga',
};

export const CHARACTER_EYE_SHAPE_LABELS: Readonly<Record<CharacterEyeShape, string>> = {
  amendoa: 'Amêndoa',
  redondo: 'Redondo',
  estreito: 'Estreito',
  puxado: 'Puxado',
  caido: 'Caído',
};

export const CHARACTER_EAR_LABELS: Readonly<Record<CharacterEar, string>> = {
  humana: 'Humana',
  pequena: 'Pequena',
  grande: 'Grande',
  elfo: 'Élfica',
  monstro: 'Monstro',
};

export const CHARACTER_BROW_LABELS: Readonly<Record<CharacterBrow, string>> = {
  natural: 'Natural',
  grossa: 'Grossa',
  fina: 'Fina',
  arqueada: 'Arqueada',
  brava: 'Brava',
  nenhuma: 'Nenhuma',
};

export const CHARACTER_EYE_COLOR_LABELS: Readonly<Record<CharacterEyeColor, string>> = {
  castanho: 'Castanho',
  mel: 'Mel',
  verde: 'Verde',
  musgo: 'Musgo',
  azul: 'Azul',
  cinza: 'Cinza',
  violeta: 'Violeta',
  rubi: 'Rubi',
};

/** Grupos de arquivo do rosto: cada escolha vira um `.glb` pequeno com o mesmo esqueleto. */
export function characterFacePieceGroups(face: CharacterFaceLook): string[] {
  const groups = [
    'cabeca',
    'globos',
    `nariz-${face.nose}`,
    `boca-${face.mouth}`,
    `olho-${face.eyeShape}`,
    `orelha-${face.ears}`,
  ];
  if (face.brows !== 'nenhuma') groups.push(`sobrancelha-${face.brows}`);
  return groups;
}

export function pickCharacterFace(source: Partial<CharacterFaceLook>): CharacterFaceLook {
  return {
    faceShape: source.faceShape ?? DEFAULT_CHARACTER_FACE.faceShape,
    nose: source.nose ?? DEFAULT_CHARACTER_FACE.nose,
    mouth: source.mouth ?? DEFAULT_CHARACTER_FACE.mouth,
    eyeShape: source.eyeShape ?? DEFAULT_CHARACTER_FACE.eyeShape,
    ears: source.ears ?? DEFAULT_CHARACTER_FACE.ears,
    brows: source.brows ?? DEFAULT_CHARACTER_FACE.brows,
    eyeColor: source.eyeColor ?? DEFAULT_CHARACTER_FACE.eyeColor,
  };
}
