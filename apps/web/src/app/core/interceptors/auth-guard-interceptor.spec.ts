import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { type Observable, firstValueFrom, isObservable } from 'rxjs';
import { AUTH_ACCESS_POLICY } from '../config/auth-access-policy';
import { authGuard } from '../guards/auth.guard';
import { AuthStore } from '../stores/auth.store';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { authInterceptor } from './auth.interceptor';

describe('authGuard & authInterceptor', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  it('blocks unauthenticated navigation in authGuard, sanitizes external targetRoute, and allows authenticated accounts', () => {
    const auth = TestBed.inject(AuthStore);
    const httpMock = TestBed.inject(HttpTestingController);
    const route = {} as ActivatedRouteSnapshot;

    const blockedResult = TestBed.runInInjectionContext(() =>
      authGuard(route, { url: '/combate' } as RouterStateSnapshot),
    );
    expect(blockedResult instanceof UrlTree || blockedResult === false).toBe(true);
    expect(auth.visitorPrompt()?.title).toContain('Arena & Guildas');
    expect(auth.visitorPrompt()?.targetRoute).toBe('/combate');

    TestBed.runInInjectionContext(() =>
      authGuard(route, { url: '//evil.example/phish' } as RouterStateSnapshot),
    );
    expect(auth.visitorPrompt()?.targetRoute).toBeUndefined();

    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });
    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture({ emailVerifiedAt: new Date().toISOString() }),
    });

    const allowedResult = TestBed.runInInjectionContext(() =>
      authGuard(route, { url: '/combate' } as RouterStateSnapshot),
    );
    expect(allowedResult).toBe(true);
  });

  it('waits for the cold-start session restore before deciding a deep link, so signed-in players are not sent to the hub', async () => {
    const auth = TestBed.inject(AuthStore);
    const httpMock = TestBed.inject(HttpTestingController);
    const route = {} as ActivatedRouteSnapshot;

    auth.restoreSession();
    expect(auth.sessionRestoring()).toBe(true);

    const pending = TestBed.runInInjectionContext(() =>
      authGuard(route, { url: '/biblioteca' } as RouterStateSnapshot),
    );
    expect(isObservable(pending)).toBe(true);
    const decision = firstValueFrom(pending as Observable<unknown>);

    httpMock
      .expectOne('/api/v1/auth/providers')
      .flush({ googleEnabled: false, webauthnEnabled: true });
    httpMock.expectOne('/api/v1/auth/session').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture({ emailVerifiedAt: new Date().toISOString() }),
    });
    TestBed.tick();

    await expect(decision).resolves.toBe(true);
    expect(auth.sessionRestoring()).toBe(false);
    expect(auth.visitorPrompt()).toBeNull();
  });

  it('attaches withCredentials on /api/* requests and retries once after refreshing an expired session', async () => {
    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    const requestPromise = firstValueFrom(http.get<{ items: unknown[] }>('/api/v1/characters'));
    const initialReq = httpMock.expectOne('/api/v1/characters');
    expect(initialReq.request.withCredentials).toBe(true);
    initialReq.flush({ message: 'Expired' }, { status: 401, statusText: 'Unauthorized' });

    const refreshReq = httpMock.expectOne('/api/v1/auth/refresh');
    expect(refreshReq.request.method).toBe('POST');
    expect(refreshReq.request.withCredentials).toBe(true);
    refreshReq.flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture({ emailVerifiedAt: new Date().toISOString() }),
    });

    await vi.waitFor(() => {
      const retriedReq = httpMock.expectOne('/api/v1/characters');
      expect(retriedReq.request.withCredentials).toBe(true);
      retriedReq.flush({ items: [] });
    });

    expect(await requestPromise).toEqual({ items: [] });
  });

  it('skips refresh loop on /api/v1/auth/login and external URLs, and propagates 401 when refresh fails', async () => {
    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    const externalPromise = firstValueFrom(http.get('https://example.com/public/status.json'));
    const externalReq = httpMock.expectOne('https://example.com/public/status.json');
    expect(externalReq.request.withCredentials).toBe(false);
    externalReq.flush({ ok: true });
    await externalPromise;

    const loginFailPromise = firstValueFrom(
      http.post('/api/v1/auth/login', { email: 'a@b.com', password: 'wrong-password' }),
    );
    httpMock
      .expectOne('/api/v1/auth/login')
      .flush({ message: 'Invalid' }, { status: 401, statusText: 'Unauthorized' });
    await expect(loginFailPromise).rejects.toThrow();
    httpMock.expectNone('/api/v1/auth/refresh');

    const protectedFailPromise = firstValueFrom(http.get('/api/v1/characters'));
    httpMock
      .expectOne('/api/v1/characters')
      .flush({ message: 'Expired' }, { status: 401, statusText: 'Unauthorized' });
    httpMock
      .expectOne('/api/v1/auth/refresh')
      .flush({ message: 'Invalid refresh' }, { status: 401, statusText: 'Unauthorized' });
    await expect(protectedFailPromise).rejects.toThrow();
  });

  it('unlocks protected feature routes in authGuard when dev access policy enables unlockGameFeaturesWithoutLogin', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AUTH_ACCESS_POLICY, useValue: { unlockGameFeaturesWithoutLogin: true } },
      ],
    }).compileComponents();

    const auth = TestBed.inject(AuthStore);
    const route = {} as ActivatedRouteSnapshot;
    const allowedInDev = TestBed.runInInjectionContext(() =>
      authGuard(route, { url: '/combate' } as RouterStateSnapshot),
    );
    expect(allowedInDev).toBe(true);
    expect(auth.visitorPrompt()).toBeNull();
  });
});
