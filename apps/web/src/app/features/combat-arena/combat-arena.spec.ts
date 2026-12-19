import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type CombatMatchState, createCombatMatch, resolveCombatTurn } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { CombatArenaPageComponent } from './combat-arena-page.component';
import { CombatArenaStore } from './services/combat-arena.store';

@Component({ template: '' })
class RouteStubComponent {}

const MATCHES = '/api/v1/combat/matches';
const MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';

function signIn(httpMock: HttpTestingController): void {
  TestBed.inject(AuthStore).login({ email: 'kael@covenant.dev', password: 'Password1234!' });
  httpMock.expectOne('/api/v1/auth/login').flush({
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture(),
  });
}

/** Herói colado no Saqueador, pronto para atacar. */
function engagedMatch(): CombatMatchState {
  const start = createCombatMatch(MATCH_ID);
  return {
    ...start,
    units: start.units.map((unit) =>
      unit.id === 'raider' ? { ...unit, position: { col: 1, row: 1 } } : unit,
    ),
  };
}

describe('Combat arena feature (MEL-21)', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: RouteStubComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    signIn(httpMock);
  });

  afterEach(() => httpMock.verify());

  it('starts a new match when the account has none and draws the 6x4 board', () => {
    const fixture = TestBed.createComponent(CombatArenaPageComponent);
    fixture.detectChanges();

    httpMock
      .expectOne(`${MATCHES}/current`)
      .flush({ message: 'Nenhuma batalha' }, { status: 404, statusText: 'Not Found' });
    const start = httpMock.expectOne(MATCHES);
    expect(start.request.method).toBe('POST');
    start.flush(createCombatMatch(MATCH_ID));
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('.arena-cell')).toHaveLength(24);
    expect(element.textContent).toContain('Vanguarda do Pacto');
    expect(element.querySelector('[data-cell="2:1"]')?.classList).toContain('arena-cell--reach');
    expect(element.querySelector<HTMLButtonElement>('[data-cell="5:1"]')?.disabled).toBe(true);
  });

  it('sends a move intent and renders the turn the server resolved', () => {
    const store = TestBed.inject(CombatArenaStore);
    store.resume();
    httpMock.expectOne(`${MATCHES}/current`).flush(createCombatMatch(MATCH_ID));

    store.moveTo({ col: 5, row: 0 });
    httpMock.expectNone(`${MATCHES}/current/actions`);

    store.moveTo({ col: 2, row: 1 });
    const req = httpMock.expectOne(`${MATCHES}/current/actions`);
    expect(req.request.body).toEqual({ type: 'move', to: { col: 2, row: 1 } });
    const resolved = resolveCombatTurn(createCombatMatch(MATCH_ID), req.request.body);
    req.flush(resolved);
    expect(store.match()?.turn).toBe(2);
    expect(store.hero()?.position).toEqual({ col: 2, row: 1 });
  });

  it('attacks a foe in range by clicking its cell and shows the result banner', () => {
    const fixture = TestBed.createComponent(CombatArenaPageComponent);
    fixture.detectChanges();
    httpMock.expectOne(`${MATCHES}/current`).flush(engagedMatch());
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('[data-cell="1:1"]')?.click();
    const req = httpMock.expectOne(`${MATCHES}/current/actions`);
    expect(req.request.body).toEqual({ type: 'attack', targetId: 'raider' });
    req.flush({ ...engagedMatch(), status: 'victory' });
    fixture.detectChanges();

    expect(element.querySelector('.arena-result')?.textContent).toContain('Vitória');
    expect(TestBed.inject(CombatArenaStore).finished()).toBe(true);
    element.querySelector<HTMLButtonElement>('.arena-result + button')?.click();
    httpMock.expectOne(MATCHES).flush(createCombatMatch(MATCH_ID));
  });

  it('tells a turn-limit defeat apart from the hero falling', () => {
    const fixture = TestBed.createComponent(CombatArenaPageComponent);
    fixture.detectChanges();
    httpMock.expectOne(`${MATCHES}/current`).flush({
      ...createCombatMatch(MATCH_ID),
      status: 'defeat',
    });
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.arena-result')?.textContent).toContain(
      'O tempo da arena acabou.',
    );
  });

  it('guards, ignores clicks while busy and surfaces server errors', () => {
    const store = TestBed.inject(CombatArenaStore);
    store.resume();
    httpMock.expectOne(`${MATCHES}/current`).flush(createCombatMatch(MATCH_ID));

    store.guard();
    store.guard();
    const req = httpMock.expectOne(`${MATCHES}/current/actions`);
    expect(req.request.body).toEqual({ type: 'guard' });
    req.flush(
      { message: 'Essa casa não está livre.' },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    expect(store.phase()).toBe('error');
    expect(store.error()).toContain('Essa casa não está livre.');
    expect(store.match()?.turn).toBe(1);
  });
});
