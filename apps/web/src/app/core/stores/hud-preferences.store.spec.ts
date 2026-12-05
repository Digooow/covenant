import { TestBed } from '@angular/core/testing';
import { resetBrowserPreferencesState } from '../../testing/test-fixtures.spec-helper';
import {
  AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY,
  AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY,
  AudioStore,
} from './audio.store';
import { HudLayoutStore, SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY } from './hud-layout.store';
import { WindowFocusStore } from './window-focus.store';

describe('Preferências do HUD e áudio em segundo plano', () => {
  beforeEach(() => {
    resetBrowserPreferencesState();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('persiste os modos de música e efeitos em segundo plano e ignora valores inválidos', () => {
    globalThis.localStorage.setItem(AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY, 'volume-maximo');
    globalThis.localStorage.setItem(AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY, 'keep');
    const audio = TestBed.inject(AudioStore);

    expect(audio.backgroundMusicMode()).toBe('off');
    expect(audio.backgroundSfxMode()).toBe('keep');

    audio.setBackgroundMusicMode('low');
    audio.setBackgroundSfxMode('off');
    expect(globalThis.localStorage.getItem(AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY)).toBe('low');
    expect(globalThis.localStorage.getItem(AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY)).toBe('off');
  });

  it('alterna a fixação da barra lateral de sistemas e grava a escolha', () => {
    const layout = TestBed.inject(HudLayoutStore);
    expect(layout.systemsSidebarPinned()).toBe(false);

    layout.toggleSystemsSidebarPinned();
    expect(layout.systemsSidebarPinned()).toBe(true);
    expect(globalThis.localStorage.getItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY)).toBe('true');
  });

  it('marca o jogo em segundo plano ao perder o foco da janela', () => {
    const focusStore = TestBed.inject(WindowFocusStore);
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    globalThis.dispatchEvent(new Event('blur'));
    expect(focusStore.isInBackground()).toBe(true);

    hasFocus.mockReturnValue(true);
    globalThis.dispatchEvent(new Event('focus'));
    expect(focusStore.isInBackground()).toBe(false);
    hasFocus.mockRestore();
  });
});
