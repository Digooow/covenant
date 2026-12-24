import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { CharacterInventoryResponse } from '@covenant/shared';
import {
  createAccountFixture,
  createCharacterSheetFixture,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import { ActiveCharacterStore } from './active-character.store';
import { AuthStore } from './auth.store';
import { injectHudInventoryItems } from '../../features/world-sandbox/world-sandbox-hud-inventory';
import { CharacterInventoryStore } from './character-inventory.store';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const SECOND_ID = '770e8400-e29b-41d4-a716-446655440000';
const LIST_URL = '/api/v1/characters?limit=20&offset=0';
const inventoryUrl = (id: string) => `/api/v1/characters/${id}/inventory`;

function inventoryOf(characterId: string): CharacterInventoryResponse {
  return {
    characterId,
    slotCount: 40,
    loadKg: 3,
    capacityKg: 45,
    version: 1,
    items: [
      {
        id: '880e8400-e29b-41d4-a716-446655440000',
        itemKey: 'pedra',
        name: 'Pedra',
        category: 'materialBruto',
        rarity: 'comum',
        quantity: 2,
        quality: 25,
        qualityBand: 'bom',
        durability: null,
        durabilityMax: 0,
        weightKg: 1.5,
        slotIndex: 0,
        equippedSlot: null,
      },
    ],
  };
}

function loginWithRoster(httpMock: HttpTestingController): void {
  TestBed.inject(AuthStore).login({ email: 'kael@covenant.dev', password: 'Password1234!' });
  httpMock.expectOne('/api/v1/auth/login').flush({
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture(),
  });
  TestBed.inject(ActiveCharacterStore).ensureLoaded();
  httpMock.expectOne(LIST_URL).flush({
    items: [
      createCharacterSheetFixture({ id: CHARACTER_ID }),
      createCharacterSheetFixture({ id: SECOND_ID, name: 'Lia Bruma' }),
    ],
    total: 2,
    limit: 20,
    offset: 0,
  });
}

describe('CharacterInventoryStore', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('não pede nada sem personagem ativo', () => {
    const store = TestBed.inject(CharacterInventoryStore);
    TestBed.tick();
    TestBed.inject(HttpTestingController).expectNone(inventoryUrl(CHARACTER_ID));
    expect(store.inventory()).toBeNull();
  });

  it('carrega a mochila do personagem ativo e troca ao trocar de personagem', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CharacterInventoryStore);
    loginWithRoster(httpMock);
    TestBed.tick();
    httpMock.expectOne(inventoryUrl(CHARACTER_ID)).flush(inventoryOf(CHARACTER_ID));
    expect(store.inventory()?.items[0]?.itemKey).toBe('pedra');

    TestBed.inject(ActiveCharacterStore).select(SECOND_ID);
    TestBed.tick();
    expect(store.inventory()).toBeNull();
    httpMock.expectOne(inventoryUrl(SECOND_ID)).flush(inventoryOf(SECOND_ID));
    expect(store.inventory()?.characterId).toBe(SECOND_ID);
  });

  it('guarda o erro e recarrega sob pedido', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CharacterInventoryStore);
    loginWithRoster(httpMock);
    TestBed.tick();
    httpMock
      .expectOne(inventoryUrl(CHARACTER_ID))
      .flush({ message: 'falhou' }, { status: 500, statusText: 'Erro' });
    expect(store.state().status).toBe('error');
    expect(store.inventory()).toBeNull();

    store.reload();
    httpMock.expectOne(inventoryUrl(CHARACTER_ID)).flush(inventoryOf(CHARACTER_ID));
    expect(store.inventory()).not.toBeNull();
  });

  it('o HUD usa o kit da ficha até a mochila salva chegar', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const items = TestBed.runInInjectionContext(() => injectHudInventoryItems());
    expect(items()).toEqual([]);
    loginWithRoster(httpMock);
    TestBed.tick();
    const kit = items();
    expect(kit.length).toBeGreaterThan(0);
    expect(kit.some((item) => item.name === 'Pedra')).toBe(false);
    httpMock.expectOne(inventoryUrl(CHARACTER_ID)).flush(inventoryOf(CHARACTER_ID));
    expect(items()).toEqual([expect.objectContaining({ name: 'Pedra', quantity: 2, weightKg: 3 })]);
  });
});
