import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { resetBrowserPreferencesState } from '../../testing/test-fixtures.spec-helper';
import { HudLayoutStore, SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY } from './hud-layout.store';
import { PrivacyConsentStore } from './privacy-consent.store';

describe('HudLayoutStore', () => {
  beforeEach(() => {
    resetBrowserPreferencesState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetBrowserPreferencesState();
    TestBed.resetTestingModule();
  });

  function setup(platform: 'browser' | 'server' = 'browser'): HudLayoutStore {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
    return TestBed.inject(HudLayoutStore);
  }

  it('restaura a barra lateral fixada a partir do armazenamento local', () => {
    globalThis.localStorage.setItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY, 'true');

    expect(setup().systemsSidebarPinned()).toBe(true);
  });

  it('trata qualquer valor diferente de "true" como barra solta', () => {
    globalThis.localStorage.setItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY, 'sim');

    expect(setup().systemsSidebarPinned()).toBe(false);
  });

  it('alterna duas vezes e grava a última escolha', () => {
    const store = setup();

    store.toggleSystemsSidebarPinned();
    store.toggleSystemsSidebarPinned();

    expect(store.systemsSidebarPinned()).toBe(false);
    expect(globalThis.localStorage.getItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY)).toBe('false');
  });

  it('registra a chave como não essencial, e o consentimento essencial a apaga', () => {
    globalThis.localStorage.setItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY, 'true');
    setup();

    TestBed.inject(PrivacyConsentStore).acceptEssentialOnly();

    expect(globalThis.localStorage.getItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY)).toBeNull();
  });

  it('sem consentimento funcional não lê nem grava a preferência', () => {
    globalThis.localStorage.setItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY, 'true');
    TestBed.configureTestingModule({});
    TestBed.inject(PrivacyConsentStore).savePreferences(false, false);
    const store = TestBed.inject(HudLayoutStore);

    expect(store.systemsSidebarPinned()).toBe(false);
    store.toggleSystemsSidebarPinned();
    store.toggleSystemsSidebarPinned();
    expect(store.systemsSidebarPinned()).toBe(false);
    expect(globalThis.localStorage.getItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY)).toBe('true');
  });

  it('segue funcionando quando o armazenamento local falha', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage bloqueado');
    });
    const store = setup();

    expect(store.systemsSidebarPinned()).toBe(false);
    expect(() => store.toggleSystemsSidebarPinned()).not.toThrow();
    expect(store.systemsSidebarPinned()).toBe(true);
  });

  it('no servidor ignora o armazenamento local', () => {
    globalThis.localStorage.setItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY, 'true');
    const store = setup('server');

    expect(store.systemsSidebarPinned()).toBe(false);
    store.toggleSystemsSidebarPinned();
    expect(globalThis.localStorage.getItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY)).toBe('true');
  });

  it('conta cada pedido para abrir o menu de configurações', () => {
    const store = setup();
    expect(store.settingsOpenSequence()).toBe(0);

    store.requestSettingsMenu();
    store.requestSettingsMenu();

    expect(store.settingsOpenSequence()).toBe(2);
  });
});
