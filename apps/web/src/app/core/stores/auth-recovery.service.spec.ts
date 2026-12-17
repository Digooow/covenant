import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { AuthRecoveryService, resolveAuthOutcomeError } from './auth-recovery.service';

const SESSION_URL = '/api/v1/auth/login';
const INVALID_FALLBACK = 'Resposta inválida.';
const SERVER_DOWN = { status: 503, statusText: 'Down' } as const;

function authenticatedSession() {
  return {
    authenticated: true,
    sessionState: 'AUTHENTICATED',
    mfaMethods: [],
    expiresInSec: 900,
    account: createAccountFixture(),
  };
}

describe('AuthRecoveryService', () => {
  let service: AuthRecoveryService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthRecoveryService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('parses the session bootstrap and falls back to null on HTTP failure', async () => {
    const guest = firstValueFrom(service.fetchSessionBootstrap());
    httpMock.expectOne('/api/v1/auth/session').flush({ authenticated: false, canRefresh: false });
    expect((await guest)?.success).toBe(true);

    const failed = firstValueFrom(service.fetchSessionBootstrap());
    httpMock.expectOne('/api/v1/auth/session').flush(null, SERVER_DOWN);
    expect(await failed).toBeNull();
  });

  it('parses auth providers and falls back to null on HTTP failure', async () => {
    const providers = firstValueFrom(service.fetchProviders());
    httpMock
      .expectOne('/api/v1/auth/providers')
      .flush({ googleEnabled: true, webauthnEnabled: false });
    expect((await providers)?.data).toEqual({ googleEnabled: true, webauthnEnabled: false });

    const failed = firstValueFrom(service.fetchProviders());
    httpMock.expectOne('/api/v1/auth/providers').flush(null, SERVER_DOWN);
    expect(await failed).toBeNull();
  });

  it('returns a parsed session or the raw HTTP error from postSession', async () => {
    const ok = firstValueFrom(service.postSession(SESSION_URL, { email: 'a@b.dev' }));
    const okRequest = httpMock.expectOne(SESSION_URL);
    expect(okRequest.request.body).toEqual({ email: 'a@b.dev' });
    okRequest.flush(authenticatedSession());
    const okOutcome = await ok;
    expect('success' in okOutcome && okOutcome.success).toBe(true);

    const failed = firstValueFrom(service.postSession(SESSION_URL, {}));
    httpMock
      .expectOne(SESSION_URL)
      .flush({ message: 'Senha incorreta.' }, { status: 401, statusText: 'Unauthorized' });
    const failedOutcome = await failed;
    expect('httpError' in failedOutcome).toBe(true);
    expect(resolveAuthOutcomeError(failedOutcome, INVALID_FALLBACK)).toBe('Senha incorreta.');
  });

  it('resolves auth outcome errors for success, invalid payloads and unreachable API', async () => {
    const invalid = firstValueFrom(service.postSession(SESSION_URL, {}));
    httpMock.expectOne(SESSION_URL).flush({ authenticated: true });
    expect(resolveAuthOutcomeError(await invalid, INVALID_FALLBACK)).toBe(INVALID_FALLBACK);

    const ok = firstValueFrom(service.verifyEmailOtp({ email: 'a@b.dev', code: '123456' }));
    httpMock.expectOne('/api/v1/auth/verify-email').flush({ message: 'Verificado.' });
    expect(resolveAuthOutcomeError(await ok, INVALID_FALLBACK)).toBeNull();

    const offline = firstValueFrom(service.requestPasswordReset({ email: 'a@b.dev' }));
    httpMock
      .expectOne('/api/v1/auth/forgot-password')
      .error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    expect(resolveAuthOutcomeError(await offline, INVALID_FALLBACK)).toContain('API indisponível');
  });

  it('posts recovery and verification payloads to their endpoints', () => {
    service.resendVerificationOtp({ email: 'a@b.dev' }).subscribe();
    service
      .resetPasswordWithOtp({ email: 'a@b.dev', code: '123456', newPassword: 'Password1234!' })
      .subscribe();

    expect(httpMock.expectOne('/api/v1/auth/resend-verification').request.body).toEqual({
      email: 'a@b.dev',
    });
    const reset = httpMock.expectOne('/api/v1/auth/reset-password');
    expect(reset.request.method).toBe('POST');
    expect(reset.request.body).toMatchObject({ code: '123456' });
    reset.flush({ message: 'Senha redefinida.' });
  });

  it('refreshes the session and returns null when the refresh fails', async () => {
    const refreshed = service.postRefreshToken();
    httpMock.expectOne('/api/v1/auth/refresh').flush(authenticatedSession());
    expect((await refreshed)?.success).toBe(true);

    const failed = service.postRefreshToken();
    httpMock.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'No' });
    expect(await failed).toBeNull();
  });

  it('completes logout even when the API fails', async () => {
    const logout = firstValueFrom(service.postLogout());
    httpMock.expectOne('/api/v1/auth/logout').flush(null, SERVER_DOWN);
    await expect(logout).resolves.toBeUndefined();
  });

  it('rejects an invalid passkey challenge before touching WebAuthn', async () => {
    const outcome = service.authenticateWithPasskey('a@b.dev');
    const optionsRequest = httpMock.expectOne('/api/v1/auth/passkeys/login/options');
    expect(optionsRequest.request.body).toEqual({ email: 'a@b.dev' });
    optionsRequest.flush({ challengeToken: 'short', options: {} });

    await expect(outcome).resolves.toEqual({ customError: 'Desafio Passkey inválido.' });
  });

  it('maps passkey HTTP failures to the API message', async () => {
    const outcome = service.authenticateWithPasskey();
    const optionsRequest = httpMock.expectOne('/api/v1/auth/passkeys/login/options');
    expect(optionsRequest.request.body).toEqual({});
    optionsRequest.flush(
      { message: 'Passkeys desativadas.' },
      { status: 403, statusText: 'Forbidden' },
    );

    await expect(outcome).resolves.toEqual({ customError: 'Passkeys desativadas.' });
  });
});
