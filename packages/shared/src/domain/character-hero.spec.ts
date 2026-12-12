import { describe, expect, it } from 'vitest';
import { CHARACTER_HERO_META, characterHeroFile, characterHeroesFor } from './character-hero';

describe('character-hero (heróis prontos)', () => {
  it('lists the ready-made heroes by body model', () => {
    expect(characterHeroesFor('male').map((hero) => hero.key)).toEqual([
      'homem-a',
      'aventureiro-a',
    ]);
    expect(characterHeroesFor('female').map((hero) => hero.key)).toEqual(['mulher-a']);
    expect(CHARACTER_HERO_META.every((hero) => hero.label.length > 0)).toBe(true);
  });

  it('builds the hero file url from its key', () => {
    expect(characterHeroFile('mulher-a')).toBe('/assets/game/models/heroi/chr_heroi_mulher-a.glb');
  });
});
