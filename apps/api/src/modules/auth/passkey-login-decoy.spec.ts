import type { ConfigService } from '@nestjs/config';
import { CryptoService } from '../../common/security/crypto.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { RedisService } from '../../infra/redis.service';
import type { AccountSessionIssuer } from './account-session-issuer.service';
import type {
  PasskeyCredentialDescriptor,
  PasskeyRepository,
} from './passkey.repository';
import { PasskeyService } from './passkey.service';
import { decoyPasskeyDescriptors } from './passkey-webauthn.util';
import type { SessionService } from './session.service';

const ENV: Partial<Record<keyof ApiEnvConfig, string>> = {
  APP_ENCRYPTION_KEY: 'f'.repeat(64),
  WEBAUTHN_RP_ID: 'localhost',
  WEBAUTHN_ORIGIN: 'http://localhost:4200',
  CORS_ORIGINS: 'http://localhost:4200',
};

const config = {
  get: (key: keyof ApiEnvConfig) => ENV[key] ?? '',
} as unknown as ConfigService<ApiEnvConfig, true>;

function buildService(found: PasskeyCredentialDescriptor[]) {
  const findDescriptors = jest.fn().mockResolvedValue(found);
  const service = new PasskeyService(
    {
      findPasskeyDescriptorsForLogin: findDescriptors,
    } as unknown as PasskeyRepository,
    { setJsonEx: jest.fn() } as unknown as RedisService,
    {} as SessionService,
    {} as AccountSessionIssuer,
    config,
    new CryptoService(config),
  );
  return { service, findDescriptors };
}

const idsOf = async (service: PasskeyService, email: string) =>
  (await service.generateLoginOptions({ email })).options.allowCredentials?.map(
    (credential) => credential.id,
  );

describe('Passkey login options without account enumeration', () => {
  it('answers an unknown e-mail with a stable fake credential', async () => {
    const { service } = buildService([]);
    const first = await idsOf(service, 'Ninguem@Exemplo.com ');
    const again = await idsOf(service, 'ninguem@exemplo.com');
    const other = await idsOf(service, 'outra@exemplo.com');

    expect(first).toHaveLength(1);
    expect(first?.[0]).toMatch(/^[\w-]{43}$/);
    expect(again).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it('keeps the real credentials when the e-mail has passkeys', async () => {
    const real = [{ credentialId: 'real-cred-1', transports: ['usb'] }];
    const { service } = buildService(real);
    expect(await idsOf(service, 'jogador@exemplo.com')).toEqual([
      'real-cred-1',
    ]);
  });

  it('adds no fake credential to the MFA step of a known session', async () => {
    const { service, findDescriptors } = buildService([]);
    const { options } = await service.generateLoginOptions({
      pendingAccountId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(findDescriptors).toHaveBeenCalledTimes(1);
    expect(options.allowCredentials).toBeUndefined();
  });

  it('derives the fake id only from the keyed seed', () => {
    const [decoy] = decoyPasskeyDescriptors('ab'.repeat(32));
    expect(decoy?.credentialId).toBe(
      Buffer.alloc(32, 0xab).toString('base64url'),
    );
    expect(decoy?.transports).toEqual(['internal', 'hybrid']);
  });
});
