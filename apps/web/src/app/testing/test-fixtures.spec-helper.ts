import type { HttpTestingController } from '@angular/common/http/testing';
import type { AccountProfile } from '@covenant/shared';

const TEST_STORAGE_KEYS = [
  'covenant_perf_pref',
  'covenant_cenario_ativo',
  'covenant_cenario_auto',
  'covenant_audio_muted',
  'covenant_audio_sfx',
  'covenant_audio_music',
  'covenant_audio_music_volume',
] as const;

export function resetBrowserPreferencesState(): void {
  document.cookie = 'covenant_consent=; Path=/; Max-Age=0';
  for (const key of TEST_STORAGE_KEYS) {
    globalThis.localStorage.removeItem(key);
  }
}

export function flushInitialRequests(httpMock: HttpTestingController): void {
  httpMock
    .match('/health/ready')
    .forEach((req) => req.flush(null, { status: 503, statusText: 'Down' }));
  httpMock
    .match('/api/v1/system/bootstrap')
    .forEach((req) => req.flush(null, { status: 503, statusText: 'Down' }));
  httpMock
    .match('/api/v1/auth/providers')
    .forEach((req) => req.flush({ googleEnabled: false, webauthnEnabled: true }));
  httpMock
    .match('/api/v1/auth/session')
    .forEach((req) => req.flush({ authenticated: false, canRefresh: false }));
}

export function createAccountFixture(overrides?: Partial<AccountProfile>): AccountProfile {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    username: 'KaelNorte',
    email: 'kael@covenant.dev',
    emailVerifiedAt: null,
    mfaEnabled: false,
    hasPassword: true,
    role: 'PLAYER',
    lastMapId: 'covenant-haven',
    lastX: 400,
    lastY: 320,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}
