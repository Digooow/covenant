import type {
  VerifiedAuthenticationResponse,
  VerifyAuthenticationResponseOpts,
} from '@simplewebauthn/server';

const verifyAssertionMock = jest.fn<
  Promise<VerifiedAuthenticationResponse>,
  [VerifyAuthenticationResponseOpts]
>();

jest.mock('@simplewebauthn/server', () => ({
  ...jest.requireActual<typeof import('@simplewebauthn/server')>(
    '@simplewebauthn/server',
  ),
  verifyAuthenticationResponse: (opts: VerifyAuthenticationResponseOpts) =>
    verifyAssertionMock(opts),
}));

import type { ConfigService } from '@nestjs/config';
import { CryptoService } from '../../common/security/crypto.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { PrismaService } from '../../infra/prisma.service';
import type { RedisService } from '../../infra/redis.service';
import { AccountSessionIssuer } from './account-session-issuer.service';
import { AuthTokenRepository } from './auth-token.repository';
import { PasskeyRepository } from './passkey.repository';
import { PasskeyService } from './passkey.service';
import type { AtomicSessionPromotionInput } from './auth-storage.ports';
import { type ActiveRedisSession, SessionService } from './session.service';

const ATTACKER_ID = '11111111-1111-4111-8111-111111111111';
const VICTIM_ID = '22222222-2222-4222-8222-222222222222';

const ENV_VALUES: Partial<Record<keyof ApiEnvConfig, unknown>> = {
  APP_ENCRYPTION_KEY: 'f'.repeat(64),
  WEBAUTHN_RP_ID: 'localhost',
  WEBAUTHN_RP_NAME: 'Covenant',
  WEBAUTHN_ORIGIN: 'http://localhost:4200',
  SESSION_TTL_SEC: 900,
  REFRESH_TTL_DAYS: 7,
};

/** Redis em memória com só o que sessões e desafios WebAuthn usam. */
class SessionMemoryStore {
  readonly kv = new Map<string, string>();
  readonly sets = new Map<string, Set<string>>();

  getJson<T>(key: string): Promise<T | null> {
    const raw = this.kv.get(key);
    return Promise.resolve(raw ? (JSON.parse(raw) as T) : null);
  }

  async consumeJson<T>(key: string): Promise<T | null> {
    const value = await this.getJson<T>(key);
    this.kv.delete(key);
    return value;
  }

  setJsonEx(key: string, _ttl: number, value: unknown): Promise<void> {
    this.kv.set(key, JSON.stringify(value));
    return Promise.resolve();
  }

  delKeys(...keys: string[]): Promise<number> {
    const removed = keys.filter((key) => this.kv.delete(key)).length;
    return Promise.resolve(removed);
  }

  addToSetWithTtl(key: string, member: string): Promise<void> {
    const members = this.sets.get(key) ?? new Set<string>();
    members.add(member);
    this.sets.set(key, members);
    return Promise.resolve();
  }

  getSetMembers(key: string): Promise<string[]> {
    return Promise.resolve([...(this.sets.get(key) ?? [])]);
  }

  removeSetMembers(key: string, ...members: string[]): Promise<void> {
    for (const member of members) this.sets.get(key)?.delete(member);
    return Promise.resolve();
  }

  promoteSession(input: AtomicSessionPromotionInput): Promise<boolean> {
    const raw = this.kv.get(input.oldKey);
    if (!raw) return Promise.resolve(false);
    const current = JSON.parse(raw) as { accountId?: string; state?: string };
    if (
      current.accountId !== input.expectedAccountId ||
      current.state !== input.expectedState
    ) {
      return Promise.resolve(false);
    }
    this.kv.set(input.newKey, JSON.stringify(input.promotedValue));
    const members = this.sets.get(input.indexKey) ?? new Set<string>();
    members.add(input.newSidHash);
    members.delete(input.oldSidHash);
    this.sets.set(input.indexKey, members);
    this.kv.delete(input.oldKey);
    return Promise.resolve(true);
  }

  sessions(): ActiveRedisSession[] {
    return [...this.kv.entries()]
      .filter(([key]) => key.startsWith('sess:'))
      .map(([, raw]) => JSON.parse(raw) as ActiveRedisSession);
  }
}

function accountRow(id: string, username: string) {
  return {
    id,
    username,
    email: `${username.toLowerCase()}@covenant.dev`,
    emailVerifiedAt: new Date('2026-12-01T00:00:00.000Z'),
    mfaEnabled: true,
    role: 'PLAYER' as const,
    passwordHash: 'argon2-hash',
    lastMapId: 'covenant-haven',
    lastX: 0,
    lastY: 0,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

function buildHarness() {
  const store = new SessionMemoryStore();
  const config = {
    get: (key: keyof ApiEnvConfig) => ENV_VALUES[key] ?? '',
  } as unknown as ConfigService<ApiEnvConfig, true>;
  const crypto = new CryptoService(config);
  const redis = store as unknown as RedisService;
  const sessionService = new SessionService(redis, crypto, config);
  const prisma = {
    accountPasskey: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'pk-attacker',
        accountId: ATTACKER_ID,
        credentialId: 'cred-attacker',
        publicKey: Buffer.from('pk').toString('base64url'),
        counter: 1,
        transports: ['internal'],
        account: accountRow(ATTACKER_ID, 'Atacante'),
      }),
      update: jest.fn().mockResolvedValue({ id: 'pk-attacker' }),
    },
    refreshToken: { create: jest.fn().mockResolvedValue({ id: 'rt-1' }) },
  } as unknown as PrismaService;
  const passkeyService = new PasskeyService(
    new PasskeyRepository(prisma),
    redis,
    sessionService,
    new AccountSessionIssuer(
      new AuthTokenRepository(prisma),
      crypto,
      sessionService,
      config,
    ),
    config,
    crypto,
  );
  return { store, sessionService, passkeyService };
}

function pendingSession(
  sessionService: SessionService,
  accountId: string,
  role: 'PLAYER' | 'ADMIN',
) {
  return sessionService.createSession({
    accountId,
    username: accountId === VICTIM_ID ? 'Vitima' : 'Atacante',
    role,
    familyId: `family-${accountId}`,
    state: 'MFA_PENDING',
    mfaMethods: ['totp'],
  });
}

describe('Passkey MFA binding (bypass de 2FA por troca de cookie)', () => {
  beforeEach(() => {
    verifyAssertionMock.mockResolvedValue({
      verified: true,
      authenticationInfo: {
        newCounter: 2,
        credentialID: 'cred-attacker',
        userVerified: true,
        credentialDeviceType: 'multiDevice',
        credentialBackedUp: true,
        origin: 'http://localhost:4200',
        rpID: 'localhost',
      },
    });
  });

  it('never promotes the victim pending session when the passkey belongs to another account', async () => {
    const { store, sessionService, passkeyService } = buildHarness();
    const victim = await pendingSession(sessionService, VICTIM_ID, 'ADMIN');
    const attacker = await pendingSession(
      sessionService,
      ATTACKER_ID,
      'PLAYER',
    );

    store.kv.set(
      'webauthn_auth:attack-challenge-token',
      JSON.stringify({ challenge: 'c-1', expectedAccountId: ATTACKER_ID }),
    );

    const result = await passkeyService.verifyLoginAssertion(
      {
        challengeToken: 'attack-challenge-token',
        response: { id: 'cred-attacker' },
      },
      victim.rawSid,
    );

    const victimSessions = store
      .sessions()
      .filter((session) => session.accountId === VICTIM_ID);
    expect(victimSessions).toHaveLength(1);
    expect(victimSessions[0]?.state).toBe('MFA_PENDING');
    expect(
      await sessionService.getSessionByRawSid(victim.rawSid),
    ).toMatchObject({ accountId: VICTIM_ID, state: 'MFA_PENDING' });

    const issued = await sessionService.getSessionByRawSid(result.sessionSid);
    expect(issued).toMatchObject({
      accountId: ATTACKER_ID,
      state: 'AUTHENTICATED',
    });
    expect(result.session.account.id).toBe(ATTACKER_ID);
    expect(attacker.rawSid).not.toBe(result.sessionSid);
  });

  it('promotes the pending session of the same account after the passkey proves the second factor', async () => {
    const { sessionService, passkeyService, store } = buildHarness();
    const pending = await pendingSession(sessionService, ATTACKER_ID, 'PLAYER');
    store.kv.set(
      'webauthn_auth:legit-challenge-token',
      JSON.stringify({ challenge: 'c-2', expectedAccountId: ATTACKER_ID }),
    );

    const result = await passkeyService.verifyLoginAssertion(
      {
        challengeToken: 'legit-challenge-token',
        response: { id: 'cred-attacker' },
      },
      pending.rawSid,
    );

    expect(await sessionService.getSessionByRawSid(pending.rawSid)).toBeNull();
    expect(
      await sessionService.getSessionByRawSid(result.sessionSid),
    ).toMatchObject({
      accountId: ATTACKER_ID,
      familyId: `family-${ATTACKER_ID}`,
      state: 'AUTHENTICATED',
    });
  });

  it('refuses to promote a session of another account or one that is not MFA_PENDING', async () => {
    const { sessionService } = buildHarness();
    const victim = await pendingSession(sessionService, VICTIM_ID, 'ADMIN');
    const authenticated = await sessionService.createSession({
      accountId: ATTACKER_ID,
      username: 'Atacante',
      familyId: 'family-auth',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });

    await expect(
      sessionService.promoteVerifiedSession(victim.rawSid, ATTACKER_ID),
    ).resolves.toBeNull();
    await expect(
      sessionService.promoteVerifiedSession(authenticated.rawSid, ATTACKER_ID),
    ).resolves.toBeNull();
    expect(
      await sessionService.getSessionByRawSid(victim.rawSid),
    ).toMatchObject({ state: 'MFA_PENDING' });
  });
});
