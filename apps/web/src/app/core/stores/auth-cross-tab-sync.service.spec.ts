import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import {
  AuthCrossTabSyncService,
  type AuthSyncBroadcastMessage,
  buildGoogleOAuthStartUrl,
} from './auth-cross-tab-sync.service';

const GOOGLE_START = '/api/v1/auth/google/start';
const SYNC_CHANNEL = 'covenant_auth_sync';
const GENERIC_GOOGLE_ERROR = 'Não foi possível autenticar com o Google. Tente novamente.';

interface DeferredRefresh {
  readonly promise: Promise<boolean>;
  readonly resolve: (ok: boolean) => void;
}

function createDeferredRefresh(): DeferredRefresh {
  let resolveRefresh: ((ok: boolean) => void) | undefined;
  const promise = new Promise<boolean>((resolve) => {
    resolveRefresh = resolve;
  });
  return { promise, resolve: (ok) => resolveRefresh?.(ok) };
}

describe('buildGoogleOAuthStartUrl', () => {
  it.each<[string | undefined, string]>([
    [undefined, GOOGLE_START],
    ['   ', GOOGLE_START],
    ['/', GOOGLE_START],
    ['//evil.example', GOOGLE_START],
    ['/inicio?x=1', GOOGLE_START],
    [' /mundo/explorar ', `${GOOGLE_START}?returnTo=%2Fmundo%2Fexplorar`],
  ])('maps %j to %s', (preferredPath, expected) => {
    expect(buildGoogleOAuthStartUrl(preferredPath)).toBe(expected);
  });
});

describe('AuthCrossTabSyncService', () => {
  let service: AuthCrossTabSyncService;
  let originalUrl: string;

  beforeEach(() => {
    originalUrl = `${globalThis.location.pathname}${globalThis.location.search}${globalThis.location.hash}`;
    TestBed.configureTestingModule({});
    service = TestBed.inject(AuthCrossTabSyncService);
  });

  afterEach(() => {
    service.ngOnDestroy();
    globalThis.history.replaceState(null, '', originalUrl);
  });

  it('maps known OAuth error codes and falls back for unknown ones', () => {
    expect(service.mapOAuthErrorCode('google_cancelled')).toBe(
      'Autenticação com Google foi cancelada.',
    );
    expect(service.mapOAuthErrorCode('google_already_linked')).toContain('outra conta');
    expect(service.mapOAuthErrorCode('something_else')).toBe(GENERIC_GOOGLE_ERROR);
  });

  it('builds security feedback from the OAuth callback result', () => {
    expect(
      service.resolveAuthenticatedOAuthFeedback({ googleLinked: true, authError: null })?.tone,
    ).toBe('ok');
    expect(
      service.resolveAuthenticatedOAuthFeedback({
        googleLinked: false,
        authError: 'oauth_state_invalid',
      }),
    ).toEqual({ tone: 'error', text: 'Sessão OAuth expirada ou inválida. Tente novamente.' });
    expect(
      service.resolveAuthenticatedOAuthFeedback({ googleLinked: false, authError: null }),
    ).toBeNull();
  });

  it('consumes OAuth callback params and keeps unrelated query and hash', () => {
    globalThis.history.replaceState(
      null,
      '',
      '/inicio?authError=google_cancelled&mfaPending=1&tab=keep#painel',
    );

    expect(service.consumeOAuthCallbackParams()).toEqual({
      googleLinked: false,
      authError: 'google_cancelled',
    });
    expect(`${globalThis.location.pathname}${globalThis.location.search}`).toBe('/inicio?tab=keep');
    expect(globalThis.location.hash).toBe('#painel');
  });

  it('leaves the URL alone when no OAuth params are present', () => {
    globalThis.history.replaceState(null, '', '/inicio?tab=keep');
    const replaceSpy = vi.spyOn(globalThis.history, 'replaceState');

    expect(service.consumeOAuthCallbackParams()).toEqual({ googleLinked: false, authError: null });
    expect(replaceSpy).not.toHaveBeenCalled();
    replaceSpy.mockRestore();
  });

  it('shares one in-flight refresh between callers and allows a new one afterwards', async () => {
    const pending = createDeferredRefresh();
    const execute = vi.fn(() => pending.promise);

    const first = service.createSingleflightRefresh(execute);
    const second = service.createSingleflightRefresh(execute);
    expect(second).toBe(first);

    const results = Promise.all([firstValueFrom(first), firstValueFrom(second)]);
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    pending.resolve(true);
    await expect(results).resolves.toEqual([true, true]);

    const next = service.createSingleflightRefresh(() => Promise.resolve(false));
    expect(next).not.toBe(first);
    await expect(firstValueFrom(next)).resolves.toBe(false);
  });

  it('turns a failed refresh into false instead of an error', async () => {
    const refresh = service.createSingleflightRefresh(() => Promise.reject(new Error('rede')));

    await expect(firstValueFrom(refresh)).resolves.toBe(false);
  });

  it('relays logout and valid sessions from other tabs and ignores malformed ones', async () => {
    const received: AuthSyncBroadcastMessage[] = [];
    service.connect((message) => received.push(message));
    const otherTab = new BroadcastChannel(SYNC_CHANNEL);

    otherTab.postMessage({ type: 'session', session: { authenticated: true } });
    otherTab.postMessage('not-an-object');
    otherTab.postMessage({ type: 'logout' });
    otherTab.postMessage({
      type: 'session',
      session: {
        authenticated: true,
        sessionState: 'AUTHENTICATED',
        mfaMethods: [],
        expiresInSec: 900,
        account: createAccountFixture(),
      },
    });

    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received[0]).toEqual({ type: 'logout' });
    expect(received[1]?.type).toBe('session');
    otherTab.close();
  });

  it('broadcasts messages to other tabs once connected', async () => {
    service.connect(() => undefined);
    const otherTab = new BroadcastChannel(SYNC_CHANNEL);
    const received: unknown[] = [];
    otherTab.addEventListener('message', (event: MessageEvent<unknown>) => {
      received.push(event.data);
    });

    service.broadcast({ type: 'logout' });

    await vi.waitFor(() => expect(received).toEqual([{ type: 'logout' }]));
    otherTab.close();
  });
});
