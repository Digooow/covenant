import type { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  resolveWebAuthnRelyingParty,
  selectPasskeyLoginTarget,
  toPasskeySummary,
} from './passkey-webauthn.util';

function createConfig(
  values: Partial<Record<keyof ApiEnvConfig, string>>,
): ConfigService<ApiEnvConfig, true> {
  return {
    get: (key: keyof ApiEnvConfig) => values[key] ?? '',
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('passkey-webauthn.util', () => {
  it('merges the WebAuthn origin with CORS origins without duplicates', () => {
    const relyingParty = resolveWebAuthnRelyingParty(
      createConfig({
        WEBAUTHN_RP_ID: 'localhost',
        WEBAUTHN_ORIGIN: ' http://localhost:4200 ',
        CORS_ORIGINS: 'http://localhost:4200, http://127.0.0.1:4200,,',
      }),
    );

    expect(relyingParty).toEqual({
      rpId: 'localhost',
      origins: ['http://localhost:4200', 'http://127.0.0.1:4200'],
    });
  });

  it('targets the pending MFA account first, then the email, else discoverable login', () => {
    const accountId = '550e8400-e29b-41d4-a716-446655440000';

    expect(
      selectPasskeyLoginTarget({
        pendingAccountId: accountId,
        email: 'jogador@exemplo.com',
      }),
    ).toEqual({ accountId });
    expect(selectPasskeyLoginTarget({ email: 'jogador@exemplo.com' })).toEqual({
      email: 'jogador@exemplo.com',
    });
    expect(selectPasskeyLoginTarget({})).toBeNull();
  });

  it('serializes passkey dates for the public summary', () => {
    const summary = toPasskeySummary({
      id: '550e8400-e29b-41d4-a716-446655440055',
      label: 'Windows Hello',
      deviceType: 'multiDevice',
      backedUp: true,
      createdAt: new Date('2026-11-20T09:00:00.000Z'),
      lastUsedAt: null,
    });

    expect(summary.createdAt).toBe('2026-11-20T09:00:00.000Z');
    expect(summary.lastUsedAt).toBeNull();
  });
});
