import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  createAccountFixture,
  createCharacterSheetFixture,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import { ACTIVE_CHARACTER_STORAGE_KEY, ActiveCharacterStore } from './active-character.store';
import { AuthStore } from './auth.store';

const LIST_URL = '/api/v1/characters?limit=20&offset=0';
const SECOND_ID = '770e8400-e29b-41d4-a716-446655440000';

function loginAsKael(httpMock: HttpTestingController): void {
  TestBed.inject(AuthStore).login({ email: 'kael@covenant.dev', password: 'Password1234!' });
  httpMock.expectOne('/api/v1/auth/login').flush({
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture(),
  });
}

describe('ActiveCharacterStore', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('não carrega nada para visitante e expõe personagem ativo nulo', () => {
    const roster = TestBed.inject(ActiveCharacterStore);
    roster.ensureLoaded();
    TestBed.inject(HttpTestingController).expectNone(LIST_URL);
    expect(roster.activeCharacter()).toBeNull();
    expect(roster.rosterState().status).toBe('idle');
  });

  it('restaura a seleção salva, troca o ativo e grava no localStorage', () => {
    globalThis.localStorage.setItem(ACTIVE_CHARACTER_STORAGE_KEY, SECOND_ID);
    const httpMock = TestBed.inject(HttpTestingController);
    loginAsKael(httpMock);
    const roster = TestBed.inject(ActiveCharacterStore);

    roster.ensureLoaded();
    roster.ensureLoaded();
    httpMock.expectOne(LIST_URL).flush({
      items: [
        createCharacterSheetFixture({ name: 'Arka Exorzi' }),
        createCharacterSheetFixture({ id: SECOND_ID, name: 'Lia Bruma' }),
      ],
      total: 2,
      limit: 20,
      offset: 0,
    });

    expect(roster.activeCharacter()?.name).toBe('Lia Bruma');
    const first = roster.characters()[0];
    expect(first).toBeDefined();
    roster.select(first?.id ?? '');
    expect(roster.activeCharacter()?.name).toBe('Arka Exorzi');
    expect(globalThis.localStorage.getItem(ACTIVE_CHARACTER_STORAGE_KEY)).toBe(first?.id);
  });

  it('cai no primeiro personagem quando a seleção salva não existe e faz upsert', () => {
    globalThis.localStorage.setItem(ACTIVE_CHARACTER_STORAGE_KEY, 'id-inexistente');
    const httpMock = TestBed.inject(HttpTestingController);
    loginAsKael(httpMock);
    const roster = TestBed.inject(ActiveCharacterStore);

    roster.load();
    httpMock.expectOne(LIST_URL).flush({
      items: [createCharacterSheetFixture({ name: 'Arka Exorzi' })],
      total: 1,
      limit: 20,
      offset: 0,
    });
    expect(roster.activeCharacter()?.name).toBe('Arka Exorzi');

    roster.upsert(createCharacterSheetFixture({ id: SECOND_ID, name: 'Lia Bruma' }));
    roster.upsert(createCharacterSheetFixture({ name: 'Arka Exorzi II' }));
    expect(roster.characters().map((item) => item.name)).toEqual(['Lia Bruma', 'Arka Exorzi II']);
  });

  it('expõe mensagem de erro quando a lista falha', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    loginAsKael(httpMock);
    const roster = TestBed.inject(ActiveCharacterStore);

    roster.load();
    httpMock
      .expectOne(LIST_URL)
      .flush({ message: 'Falha temporária' }, { status: 503, statusText: 'Unavailable' });
    expect(roster.loadErrorMessage()).toContain('Falha temporária');
  });
});
