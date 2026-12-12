import { describe, expect, it } from 'vitest';
import {
  CHARACTER_KIT_SLOTS,
  DEFAULT_CHARACTER_KIT_LOOK,
  characterKitBodyFile,
  characterKitHairFile,
  characterKitLoadoutBodyFile,
  characterKitLookKey,
  characterKitClipFor,
  characterKitOutfitFile,
  characterKitPartFiles,
  characterHeroHairFile,
  characterOutfitChoices,
  outfitForModelChange,
  resolveCharacterKitLoadout,
  seededCharacterKitLook,
} from './character-kit';

describe('character-kit (personagens modulares)', () => {
  it('resolves an appearance into body, hair, colors and per-slot equipment', () => {
    const loadout = resolveCharacterKitLoadout(
      {
        bodyModel: 'female',
        skinTone: 'bronze',
        hairStyle: 'long',
        hairColor: 'copper',
        outfitStyle: 'tunic',
      },
      'world',
    );
    expect(loadout.hair).toBe('long');
    expect(loadout.skinColorHex).toBe('#a56a3f');
    expect(loadout.hairColorHex).toBe('#d98a2b');
    expect(loadout.equipment).toEqual({
      torso: 'peasant',
      arms: 'peasant',
      legs: 'peasant',
      feet: 'peasant',
    });
  });

  it('equips the full ranger set with hood for the hooded style', () => {
    const loadout = resolveCharacterKitLoadout(
      {
        bodyModel: 'male',
        skinTone: 'ochre',
        hairStyle: 'hooded',
        hairColor: 'obsidian',
        outfitStyle: 'tunic',
      },
      'world',
    );
    expect(Object.keys(loadout.equipment).sort()).toEqual([...CHARACTER_KIT_SLOTS].sort());
    expect(loadout.equipment.head).toBe('ranger');
  });

  it('builds asset urls and animation clips from typed keys', () => {
    expect(characterKitBodyFile('male', 'world')).toBe(
      '/assets/game/models/kit/world/chr_kit_body_male.glb',
    );
    expect(characterKitOutfitFile('ranger', 'female', 'feet', 'studio')).toBe(
      '/assets/game/models/kit/studio/chr_kit_outfit_ranger-female-feet.glb',
    );
    expect(characterKitHairFile('buns', 'male', 'world')).toBe(
      '/assets/game/models/kit/world/chr_kit_hair_buns-male.glb',
    );
    expect(characterKitClipFor('run')).toBe('run');
    expect(characterKitClipFor('fall')).toBe(characterKitClipFor('jump'));
  });

  it('lists one file per equipped slot and drops hair under a head piece', () => {
    const bare = resolveCharacterKitLoadout(
      {
        bodyModel: 'male',
        skinTone: 'sand',
        hairStyle: 'long',
        hairColor: 'copper',
        outfitStyle: 'apron',
      },
      'world',
    );
    expect(characterKitPartFiles(bare).map((part) => part.slot)).toEqual([
      'torso',
      'legs',
      'feet',
      'hair',
    ]);
    const hooded = resolveCharacterKitLoadout(
      {
        ...DEFAULT_CHARACTER_KIT_LOOK,
        hairStyle: 'hooded',
      },
      'world',
    );
    const slots = characterKitPartFiles(hooded).map((part) => part.slot);
    expect(slots).toContain('head');
    expect(slots).not.toContain('hair');
  });

  it('seeds a stable look for remote players', () => {
    expect(seededCharacterKitLook('conta-a')).toEqual(seededCharacterKitLook('conta-a'));
    const bodies = new Set(
      Array.from({ length: 20 }, (_, index) => seededCharacterKitLook(`conta-${index}`).bodyModel),
    );
    expect(bodies.size).toBe(2);
  });

  it('swaps the body for a ready-made hero and keeps kit outfits plus hero-fitted hair', () => {
    const look = {
      ...DEFAULT_CHARACTER_KIT_LOOK,
      bodyModel: 'female' as const,
      hairStyle: 'short' as const,
      heroModel: 'homem-a' as const,
    };
    const loadout = resolveCharacterKitLoadout(look, 'studio');
    expect(loadout.heroModel).toBe('homem-a');
    expect(loadout.bodyModel).toBe('male');
    expect(characterKitLoadoutBodyFile(loadout)).toBe(
      '/assets/game/models/heroi/chr_heroi_homem-a.glb',
    );
    const urls = characterKitPartFiles(loadout).map((part) => part.url);
    expect(urls.every((url) => !url.includes('-female'))).toBe(true);
    expect(urls.at(-1)).toBe(characterHeroHairFile('homem-a', loadout.hair ?? 'simpleparted'));
    expect(urls.length).toBeGreaterThan(1);
    const hooded = resolveCharacterKitLoadout({ ...look, hairStyle: 'hooded' }, 'studio');
    expect(hooded.equipment.head).toBeUndefined();
    expect(hooded.equipment.torso).toBe('ranger');
  });

  it('lets a hero keep the original Tripo clothes and resets that choice for the kit', () => {
    const look = {
      ...DEFAULT_CHARACTER_KIT_LOOK,
      hairStyle: 'hooded' as const,
      outfitStyle: 'original' as const,
      heroModel: 'mulher-a' as const,
    };
    const loadout = resolveCharacterKitLoadout(look, 'world');
    expect(loadout.equipment).toEqual({});
    expect(characterKitPartFiles(loadout).map((part) => part.slot)).toEqual(['hair']);
    expect(characterOutfitChoices('mulher-a')).toContain('original');
    expect(characterOutfitChoices(null)).not.toContain('original');
    expect(outfitForModelChange('cloak', 'homem-a')).toBe('original');
    expect(outfitForModelChange('original', null)).toBe('tunic');
    expect(outfitForModelChange('vest', null)).toBe('vest');
    for (let i = 0; i < 30; i += 1) {
      expect(seededCharacterKitLook(`semente-${i}`).outfitStyle).not.toBe('original');
    }
  });

  it('keeps the painted hair of a hero that brings its own', () => {
    const look = { ...DEFAULT_CHARACTER_KIT_LOOK, heroModel: 'aventureiro-a' as const };
    const loadout = resolveCharacterKitLoadout({ ...look, outfitStyle: 'original' }, 'studio');
    expect(loadout.hair).toBeNull();
    expect(characterKitPartFiles(loadout)).toEqual([]);
    expect(characterKitLoadoutBodyFile(loadout)).toBe(
      '/assets/game/models/heroi/chr_heroi_aventureiro-a.glb',
    );
  });

  it('uses the Tripo rig and animations of a hero as delivered, without kit pieces', () => {
    const look = { ...DEFAULT_CHARACTER_KIT_LOOK, heroModel: 'aventureiro-a' as const };
    const loadout = resolveCharacterKitLoadout({ ...look, outfitStyle: 'cloak' }, 'world');
    expect(loadout.ownAnimations).toBe(true);
    expect(loadout.equipment).toEqual({});
    expect(characterKitPartFiles(loadout)).toEqual([]);
    expect(characterOutfitChoices('aventureiro-a')).toEqual(['original']);
    expect(
      resolveCharacterKitLoadout({ ...look, heroModel: 'homem-a' }, 'world').ownAnimations,
    ).toBe(false);
  });

  it('keeps the kit body when no hero is picked and keys looks by hero', () => {
    const loadout = resolveCharacterKitLoadout(DEFAULT_CHARACTER_KIT_LOOK, 'world');
    expect(loadout.heroModel).toBeNull();
    expect(characterKitLoadoutBodyFile(loadout)).toBe(characterKitBodyFile('male', 'world'));
    const hero = characterKitLookKey({ ...DEFAULT_CHARACTER_KIT_LOOK, heroModel: 'homem-a' });
    expect(hero).not.toBe(characterKitLookKey(DEFAULT_CHARACTER_KIT_LOOK));
  });
});
