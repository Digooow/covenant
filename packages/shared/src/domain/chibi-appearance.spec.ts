import { describe, expect, it } from 'vitest';
import { CharacterAppearanceSchema } from '../schemas/character.schemas';
import {
  CHARACTER_EYE_COLORS,
  CHARACTER_FACE_STYLES,
  CHARACTER_HAIR_COLORS,
  CHARACTER_SKIN_TONES,
} from './character-presets';
import {
  CHIBI_EYE_COLOR_OPTIONS,
  CHIBI_FACE_OPTIONS,
  CHIBI_HAIR_COLOR_OPTIONS,
  CHIBI_OUTFIT_COLOR_OPTIONS,
  CHIBI_SKIN_OPTIONS,
  ChibiAppearanceSchema,
  DEFAULT_CHIBI_APPEARANCE,
  chibiColorHex,
  resolveChibiAppearance,
  seededChibiAppearance,
} from './chibi-appearance';

const HEX_RE = /^#[0-9a-f]{6}$/;

describe('chibi-appearance (kit modular do personagem)', () => {
  it('exposes one labelled option per preset key with ATLAS hex colors', () => {
    expect(CHIBI_FACE_OPTIONS.map((option) => option.key)).toEqual([...CHARACTER_FACE_STYLES]);
    expect(CHIBI_SKIN_OPTIONS).toHaveLength(CHARACTER_SKIN_TONES.length);
    expect(CHIBI_HAIR_COLOR_OPTIONS).toHaveLength(CHARACTER_HAIR_COLORS.length);
    expect(CHIBI_EYE_COLOR_OPTIONS).toHaveLength(CHARACTER_EYE_COLORS.length);
    const colors = [
      ...CHIBI_SKIN_OPTIONS,
      ...CHIBI_HAIR_COLOR_OPTIONS,
      ...CHIBI_EYE_COLOR_OPTIONS,
      ...CHIBI_OUTFIT_COLOR_OPTIONS,
    ];
    for (const option of colors) {
      expect(option.hex).toMatch(HEX_RE);
      expect(option.label).not.toBe(option.key);
    }
    expect(chibiColorHex(CHIBI_SKIN_OPTIONS, 'porcelain')).toBe('#f1c9a5');
  });

  it('fills missing fields from the default appearance', () => {
    expect(resolveChibiAppearance(null)).toEqual(DEFAULT_CHIBI_APPEARANCE);
    const sheetAppearance = CharacterAppearanceSchema.parse({ hairStyle: 'braid' });
    expect(resolveChibiAppearance(sheetAppearance)).toEqual({
      ...DEFAULT_CHIBI_APPEARANCE,
      hairStyle: 'braid',
    });
  });

  it('accepts face and eye choices on the character appearance contract', () => {
    const parsed = CharacterAppearanceSchema.parse({ faceStyle: 'calm', eyeColor: 'amber' });
    expect(parsed.faceStyle).toBe('calm');
    expect(CharacterAppearanceSchema.safeParse({ faceStyle: 'robot' }).success).toBe(false);
  });

  it('derives a stable, valid appearance from a seed', () => {
    const seed = '550e8400-e29b-41d4-a716-446655440000';
    const first = seededChibiAppearance(seed);
    expect(seededChibiAppearance(seed)).toEqual(first);
    expect(ChibiAppearanceSchema.parse(first)).toEqual(first);
    const variety = new Set(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((s) => seededChibiAppearance(s).hairStyle),
    );
    expect(variety.size).toBeGreaterThan(1);
  });
});
