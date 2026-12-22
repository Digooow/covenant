import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { routes } from '../../app.routes';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { buildGoogleOAuthStartUrl } from './auth-cross-tab-sync.service';
import { AuthStore } from './auth.store';
import { SecurityIamStore } from './security-iam.store';

describe('AuthStore & SecurityIamStore', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('manages opaque BFF session state machine without JWT in JS and updates OTP verification', async () => {
    const auth = TestBed.inject(AuthStore);
    const httpMock = TestBed.inject(HttpTestingController);

    expect(auth.isAuthenticated()).toBe(false);
    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });

    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'MFA_PENDING',
      mfaMethods: ['totp'],
      expiresInSec: 900,
      account: createAccountFixture({ mfaEnabled: true }),
    });

    expect(auth.isMfaPending()).toBe(true);
    expect(auth.isAuthenticated()).toBe(false);

    auth.verifyMfaChallenge({ method: 'totp', code: '123456' });
    httpMock.expectOne('/api/v1/auth/mfa/verify').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: ['totp', 'backup_code'],
      expiresInSec: 900,
      account: createAccountFixture({ mfaEnabled: true }),
    });

    expect(auth.isMfaPending()).toBe(false);
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.account()?.username).toBe('KaelNorte');
    expect(auth.account()?.emailVerifiedAt).toBeNull();

    const router = TestBed.inject(Router);
    router.resetConfig(routes);
    const navSpy = vi.spyOn(router, 'navigateByUrl');
    auth.requestAccountAccess('Verificar E-mail', 'Confirme seu OTP.', '/combate', 'verify-email');
    expect(auth.visitorPrompt()).not.toBeNull();

    auth.verifyEmailOtp({ email: 'KAEL@COVENANT.DEV', code: '123456' });
    httpMock
      .expectOne('/api/v1/auth/verify-email')
      .flush({ message: 'E-mail verificado com sucesso.' });
    expect(auth.account()?.emailVerifiedAt).not.toBeNull();
    expect(auth.visitorPrompt()).toBeNull();
    expect(navSpy).toHaveBeenCalledWith('/combate');
    await navSpy.mock.results[0]?.value;
    expect(router.url).toBe('/combate');

    auth.logout();
    httpMock
      .expectOne('/api/v1/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.account()).toBeNull();
  });

  it('handles ?googleLinked=1 callback return by cleaning URL, opening security modal, and surfacing feedback', () => {
    const auth = TestBed.inject(AuthStore);
    const iam = TestBed.inject(SecurityIamStore);
    const httpMock = TestBed.inject(HttpTestingController);
    const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    window.history.replaceState(null, '', '/?googleLinked=1&tab=keep');
    try {
      void auth.restoreSession();
      httpMock
        .expectOne('/api/v1/auth/providers')
        .flush({ googleEnabled: true, webauthnEnabled: true });
      httpMock.expectOne('/api/v1/auth/session').flush({
        authenticated: true,
        sessionState: 'AUTHENTICATED',
        mfaMethods: ['totp', 'backup_code'],
        expiresInSec: 900,
        account: createAccountFixture({
          emailVerifiedAt: new Date().toISOString(),
          mfaEnabled: true,
        }),
      });

      expect(window.location.search).toBe('?tab=keep');
      expect(auth.securityModalOpen()).toBe(true);

      iam.openDialog();
      expect(iam.feedback()).toEqual({
        tone: 'ok',
        text: 'Conta Google vinculada com sucesso via OAuth 2.0 PKCE.',
      });
      httpMock.expectOne('/api/v1/auth/security/overview').flush({
        mfaEnabled: true,
        hasPassword: true,
        passkeys: [],
        providers: {
          googleEnabled: true,
          googleLinked: true,
          googleEmail: 'kael@covenant.dev',
        },
      });
    } finally {
      window.history.replaceState(null, '', originalUrl || '/');
    }
  });

  it('handles ?authError from Google OAuth callback for both authenticated linking errors and visitor login failures', () => {
    const auth = TestBed.inject(AuthStore);
    const iam = TestBed.inject(SecurityIamStore);
    const httpMock = TestBed.inject(HttpTestingController);
    const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    window.history.replaceState(null, '', '/?authError=google_already_linked');
    try {
      void auth.restoreSession();
      httpMock
        .expectOne('/api/v1/auth/providers')
        .flush({ googleEnabled: true, webauthnEnabled: true });
      httpMock.expectOne('/api/v1/auth/session').flush({
        authenticated: true,
        sessionState: 'AUTHENTICATED',
        mfaMethods: [],
        expiresInSec: 900,
        account: createAccountFixture({ emailVerifiedAt: new Date().toISOString() }),
      });

      expect(window.location.search).toBe('');
      expect(auth.securityModalOpen()).toBe(true);
      iam.openDialog();
      expect(iam.feedback()).toEqual({
        tone: 'error',
        text: 'Esta conta Google já está vinculada a outra conta.',
      });
      httpMock.expectOne('/api/v1/auth/security/overview').flush({
        mfaEnabled: false,
        hasPassword: true,
        passkeys: [],
        providers: {
          googleEnabled: true,
          googleLinked: false,
          googleEmail: null,
        },
      });

      window.history.replaceState(null, '', '/?authError=google_cancelled');
      void auth.restoreSession();
      httpMock
        .expectOne('/api/v1/auth/providers')
        .flush({ googleEnabled: true, webauthnEnabled: true });
      httpMock.expectOne('/api/v1/auth/session').flush({
        authenticated: false,
        canRefresh: false,
      });

      expect(window.location.search).toBe('');
      expect(auth.visitorPrompt()?.initialMode).toBe('login');
      expect(auth.mutationState()).toEqual({
        status: 'error',
        message: 'Autenticação com Google foi cancelada.',
      });
    } finally {
      window.history.replaceState(null, '', originalUrl || '/');
    }
  });

  it('manages active sessions and revokes other sessions in SecurityIamStore', async () => {
    const iam = TestBed.inject(SecurityIamStore);
    const httpMock = TestBed.inject(HttpTestingController);

    const loadPromise = iam.loadSessions();
    httpMock.expectOne('/api/v1/auth/sessions').flush({
      sessions: [
        {
          familyId: '550e8400-e29b-41d4-a716-446655440001',
          createdAt: '2026-11-20T10:00:00.000Z',
          expiresAt: '2026-11-27T10:00:00.000Z',
          isCurrent: true,
        },
        {
          familyId: '550e8400-e29b-41d4-a716-446655440002',
          createdAt: '2026-11-19T10:00:00.000Z',
          expiresAt: '2026-11-26T10:00:00.000Z',
          isCurrent: false,
        },
      ],
    });
    await loadPromise;
    expect(iam.sessionsState().status).toBe('ready');

    const revokePromise = iam.revokeOtherSessions();
    httpMock.expectOne('/api/v1/auth/sessions/revoke-others').flush({
      revokedCount: 1,
      message: '1 outra(s) sessão(ões) encerrada(s) com sucesso.',
    });
    await Promise.resolve();
    httpMock.expectOne('/api/v1/auth/sessions').flush({
      sessions: [
        {
          familyId: '550e8400-e29b-41d4-a716-446655440001',
          createdAt: '2026-11-20T10:00:00.000Z',
          expiresAt: '2026-11-27T10:00:00.000Z',
          isCurrent: true,
        },
      ],
    });
    await revokePromise;
    expect(iam.feedback()?.tone).toBe('ok');
  });

  it('deletes account via DELETE /api/v1/auth/me (LGPD) and clears local auth session', async () => {
    const auth = TestBed.inject(AuthStore);
    const iam = TestBed.inject(SecurityIamStore);
    const httpMock = TestBed.inject(HttpTestingController);

    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });
    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture({ emailVerifiedAt: new Date().toISOString() }),
    });
    expect(auth.isAuthenticated()).toBe(true);

    const deletePromise = iam.deleteAccount({
      confirmUsername: 'kael',
      password: 'Password1234!',
    });
    const deleteReq = httpMock.expectOne('/api/v1/auth/me');
    expect(deleteReq.request.method).toBe('DELETE');
    expect(deleteReq.request.body).toEqual({ confirmUsername: 'kael', password: 'Password1234!' });
    deleteReq.flush({
      message: 'Conta e dados pessoais eliminados permanentemente (LGPD).',
    });
    await Promise.resolve();
    httpMock
      .expectOne('/api/v1/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });
    await deletePromise;

    expect(iam.dialogOpen()).toBe(false);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.account()).toBeNull();
  });

  it('drops an in-flight refresh response that resolves after logout', async () => {
    const auth = TestBed.inject(AuthStore);
    const httpMock = TestBed.inject(HttpTestingController);
    const account = createAccountFixture({ emailVerifiedAt: new Date().toISOString() });

    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });
    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account,
    });

    const refreshPromise = firstValueFrom(auth.refreshSession());
    const refreshReq = httpMock.expectOne('/api/v1/auth/refresh');

    auth.logout();
    httpMock
      .expectOne('/api/v1/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });

    refreshReq.flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account,
    });

    await expect(refreshPromise).resolves.toBe(false);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.account()).toBeNull();
  });

  it('deduplicates initial bootstrap via restoreInitialSession while resolving when authenticated', async () => {
    const auth = TestBed.inject(AuthStore);
    const httpMock = TestBed.inject(HttpTestingController);

    const first = auth.restoreInitialSession();
    const second = auth.restoreInitialSession();
    expect(first).toBe(second);

    httpMock
      .expectOne('/api/v1/auth/providers')
      .flush({ googleEnabled: false, webauthnEnabled: true });
    httpMock.expectOne('/api/v1/auth/session').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: ['totp'],
      expiresInSec: 900,
      account: createAccountFixture({ role: 'ADMIN', mfaEnabled: true }),
    });

    await expect(first).resolves.toBeUndefined();
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.account()?.role).toBe('ADMIN');
  });

  it('builds safe Google OAuth start URLs preserving /inicio or protected targetRoute', () => {
    expect(buildGoogleOAuthStartUrl('/')).toBe('/api/v1/auth/google/start');
    expect(buildGoogleOAuthStartUrl('/inicio')).toBe(
      '/api/v1/auth/google/start?returnTo=%2Finicio',
    );
    expect(buildGoogleOAuthStartUrl('//evil.com')).toBe('/api/v1/auth/google/start');

    const auth = TestBed.inject(AuthStore);
    const originalUrl = `${globalThis.location.pathname}${globalThis.location.search}${globalThis.location.hash}`;
    globalThis.history.replaceState(null, '', '/inicio');
    try {
      expect(auth.resolveGoogleStartUrl()).toBe('/api/v1/auth/google/start?returnTo=%2Finicio');
      auth.requestAccountAccess('Explorar', 'Entrar', '/mundo/explorar');
      expect(auth.resolveGoogleStartUrl()).toBe(
        '/api/v1/auth/google/start?returnTo=%2Fmundo%2Fexplorar',
      );
    } finally {
      globalThis.history.replaceState(null, '', originalUrl || '/');
    }
  });
});
