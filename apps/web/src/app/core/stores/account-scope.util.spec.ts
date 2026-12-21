import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BooksStore } from '../../features/books/services/books.store';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { createAccountEpoch, resetOnAccountChange } from './account-scope.util';
import { ACTIVE_CHARACTER_STORAGE_KEY, ActiveCharacterStore } from './active-character.store';
import { AuthStore } from './auth.store';
import { SecurityIamStore } from './security-iam.store';

const SECOND_ACCOUNT_ID = '990e8400-e29b-41d4-a716-446655440000';

@Injectable({ providedIn: 'root' })
class ResetProbe {
  resets = 0;

  constructor() {
    resetOnAccountChange(() => (this.resets += 1));
  }
}

function signIn(httpMock: HttpTestingController, accountId?: string): void {
  TestBed.inject(AuthStore).login({ email: 'kael@covenant.dev', password: 'Password1234!' });
  httpMock.expectOne('/api/v1/auth/login').flush({
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture(accountId ? { id: accountId } : undefined),
  });
  TestBed.tick();
}

function signOut(httpMock: HttpTestingController): void {
  TestBed.inject(AuthStore).logout();
  httpMock.expectOne('/api/v1/auth/logout').flush({ message: 'ok' });
  TestBed.tick();
}

describe('resetOnAccountChange (dados de conta em stores root)', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('resets on logout and on account switch, never for a visitor who never signed in', () => {
    const probe = TestBed.inject(ResetProbe);
    TestBed.tick();
    expect(probe.resets).toBe(0);

    signIn(httpMock);
    expect(probe.resets).toBe(0);

    signOut(httpMock);
    expect(probe.resets).toBe(1);

    signIn(httpMock);
    signIn(httpMock, SECOND_ACCOUNT_ID);
    expect(probe.resets).toBe(2);
  });

  it('drops the TOTP secret and the session list of SecurityIamStore after logout', async () => {
    signIn(httpMock);
    const security = TestBed.inject(SecurityIamStore);
    TestBed.tick();

    const setup = security.startTotpSetup();
    httpMock.expectOne('/api/v1/auth/mfa/totp/setup').flush({
      secretBase32: 'JBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/Covenant:kael?secret=JBSWY3DPEHPK3PXP',
      qrDataUrl: 'data:image/png;base64,AAAA',
    });
    await setup;
    expect(security.totpState().status).toBe('qr-ready');

    signOut(httpMock);

    expect(security.totpState()).toEqual({ status: 'idle' });
    expect(security.sessionsState()).toEqual({ status: 'idle' });
    expect(security.overviewState()).toEqual({ status: 'idle' });
  });

  it('cancels the private shelf load of BooksStore when the account leaves', () => {
    signIn(httpMock);
    const books = TestBed.inject(BooksStore);
    TestBed.tick();

    books.loadShelf('mine');
    const pending = httpMock.expectOne((req) => req.url === '/api/v1/books/mine');

    signOut(httpMock);

    expect(pending.cancelled).toBe(true);
    expect(books.shelf()).toEqual({ status: 'idle' });
    expect(books.scope()).toBe('library');
  });

  it('discards stale SecurityIamStore TOTP responses after logout via account epoch', async () => {
    const guard = createAccountEpoch();
    const initial = guard.current();
    guard.bump();
    expect(guard.isCurrent(initial)).toBe(false);

    signIn(httpMock);
    const security = TestBed.inject(SecurityIamStore);
    TestBed.tick();

    const pendingSetup = security.startTotpSetup();
    const req = httpMock.expectOne('/api/v1/auth/mfa/totp/setup');
    signOut(httpMock);
    req.flush({
      secretBase32: 'JBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/Covenant:kael?secret=JBSWY3DPEHPK3PXP',
      qrDataUrl: 'data:image/png;base64,AAAA',
    });
    await pendingSetup;

    expect(security.totpState()).toEqual({ status: 'idle' });
    expect(security.busyAction()).toBeNull();
  });

  it('clears persisted active character id when roster returns empty', () => {
    globalThis.localStorage.setItem(ACTIVE_CHARACTER_STORAGE_KEY, 'char-stale-id');
    signIn(httpMock);
    const active = TestBed.inject(ActiveCharacterStore);
    TestBed.tick();

    active.load();
    httpMock
      .expectOne((req) => req.url === '/api/v1/characters')
      .flush({ items: [], total: 0, limit: 20, offset: 0 });

    expect(active.selectedId()).toBeNull();
    expect(globalThis.localStorage.getItem(ACTIVE_CHARACTER_STORAGE_KEY)).toBeNull();
  });
});
