import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type CharacterSheet, DEFAULT_CHIBI_APPEARANCE } from '@covenant/shared';
import {
  createCharacterSheetFixture,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import { ActiveCharacterStore } from './active-character.store';
import { CHIBI_APPEARANCE_STORAGE_KEY, ChibiAppearanceStore } from './chibi-appearance.store';

describe('ChibiAppearanceStore', () => {
  const activeCharacter = signal<CharacterSheet | null>(null);

  function createStore(): ChibiAppearanceStore {
    TestBed.configureTestingModule({
      providers: [{ provide: ActiveCharacterStore, useValue: { activeCharacter } }],
    });
    return TestBed.inject(ChibiAppearanceStore);
  }

  beforeEach(() => {
    resetBrowserPreferencesState();
    activeCharacter.set(null);
  });

  afterEach(() => resetBrowserPreferencesState());

  it('falls back to the active character appearance, then to defaults', () => {
    const store = createStore();
    expect(store.appearance()).toEqual(DEFAULT_CHIBI_APPEARANCE);

    const sheet = createCharacterSheetFixture();
    activeCharacter.set({ ...sheet, appearance: { ...sheet.appearance, hairStyle: 'curly' } });
    expect(store.appearance().hairStyle).toBe('curly');
    expect(store.hasLocalChoice()).toBe(false);
  });

  it('persists valid local choices and rejects unknown values', () => {
    const store = createStore();
    expect(store.choose('faceStyle', 'cheerful')).toBe(true);
    expect(store.choose('hairColor', 'neon')).toBe(false);
    expect(store.appearance().faceStyle).toBe('cheerful');
    expect(store.hasLocalChoice()).toBe(true);
    const stored = JSON.parse(
      globalThis.localStorage.getItem(CHIBI_APPEARANCE_STORAGE_KEY) ?? '{}',
    );
    expect(stored.faceStyle).toBe('cheerful');

    store.resetToCharacter();
    expect(store.appearance()).toEqual(DEFAULT_CHIBI_APPEARANCE);
    expect(globalThis.localStorage.getItem(CHIBI_APPEARANCE_STORAGE_KEY)).toBeNull();
  });

  it('restores a stored choice and ignores corrupted payloads', () => {
    globalThis.localStorage.setItem(
      CHIBI_APPEARANCE_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_CHIBI_APPEARANCE, eyeColor: 'amethyst' }),
    );
    expect(createStore().appearance().eyeColor).toBe('amethyst');

    TestBed.resetTestingModule();
    globalThis.localStorage.setItem(CHIBI_APPEARANCE_STORAGE_KEY, '{not json');
    expect(createStore().hasLocalChoice()).toBe(false);
  });
});
