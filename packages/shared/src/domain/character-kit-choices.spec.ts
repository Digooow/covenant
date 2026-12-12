import { describe, expect, it } from 'vitest';
import {
  CHARACTER_HAIR_COLOR_HEX,
  CHARACTER_HAIR_COLOR_LABELS,
  CHARACTER_HAIR_STYLE_LABELS,
  CHARACTER_KIT_SHOWCASE_CLIPS,
  CHARACTER_OUTFIT_STYLE_LABELS,
  CHARACTER_SKIN_TONE_HEX,
  CHARACTER_SKIN_TONE_LABELS,
  cycleCharacterChoice,
} from './character-kit-choices';
import { CHARACTER_KIT_CLIPS } from './character-kit';
import {
  CHARACTER_HAIR_COLORS,
  CHARACTER_HAIR_STYLES,
  CHARACTER_KIT_OUTFIT_STYLES,
  CHARACTER_OUTFIT_STYLES,
  CHARACTER_SKIN_TONES,
} from './character-presets';

describe('character-kit-choices (escolhas do Estúdio)', () => {
  it('labels every appearance option in pt-BR', () => {
    expect(Object.keys(CHARACTER_SKIN_TONE_LABELS)).toEqual([...CHARACTER_SKIN_TONES]);
    expect(Object.keys(CHARACTER_HAIR_COLOR_LABELS)).toEqual([...CHARACTER_HAIR_COLORS]);
    expect(Object.keys(CHARACTER_HAIR_STYLE_LABELS)).toEqual([...CHARACTER_HAIR_STYLES]);
    expect(Object.keys(CHARACTER_OUTFIT_STYLE_LABELS)).toEqual([...CHARACTER_OUTFIT_STYLES]);
  });

  it('gives a hex swatch for every skin tone and hair color', () => {
    for (const hex of [
      ...Object.values(CHARACTER_SKIN_TONE_HEX),
      ...Object.values(CHARACTER_HAIR_COLOR_HEX),
    ]) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('only showcases clips that the shared animation file ships', () => {
    for (const [clip] of CHARACTER_KIT_SHOWCASE_CLIPS) {
      expect(CHARACTER_KIT_CLIPS).toContain(clip);
    }
  });

  it('cycles choices in both directions and wraps around', () => {
    expect(cycleCharacterChoice(CHARACTER_KIT_OUTFIT_STYLES, 'tunic', 1)).toBe('cloak');
    expect(cycleCharacterChoice(CHARACTER_KIT_OUTFIT_STYLES, 'tunic', -1)).toBe('vest');
    expect(cycleCharacterChoice(CHARACTER_KIT_OUTFIT_STYLES, 'vest', 1)).toBe('tunic');
  });
});
