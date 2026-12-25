import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { CryptoService } from '../../common/security/crypto.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { AppActivityTracker } from '../../infra/app-activity.tracker';
import type { PrismaService } from '../../infra/prisma.service';
import type { RedisService } from '../../infra/redis.service';
import { AccountGdprService } from './account-gdpr.service';
import { AccountRecoveryService } from './account-recovery.service';
import { AccountSessionIssuer } from './account-session-issuer.service';
import { AccountRepository } from './account.repository';
import { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import { AuthTokenRepository } from './auth-token.repository';
import { AuthService } from './auth.service';
import { CredentialsAuthService } from './credentials-auth.service';
import { OtpService } from './otp.service';
import { SessionManagementService } from './session-management.service';
import { SessionService } from './session.service';
import { TokenRefreshService } from './token-refresh.service';
import { ARGON2_TEST_TIMEOUT_MS } from '../../testing/argon2-test-timeout';

jest.setTimeout(ARGON2_TEST_TIMEOUT_MS);

const TEST_ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const BASE_CONFIG: Record<string, string | number | boolean> = {
  APP_ENCRYPTION_KEY:
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  SESSION_TTL_SEC: 900,
  REFRESH_TTL_DAYS: 7,
  OTP_TTL_SEC: 600,
  OTP_MAX_ATTEMPTS: 3,
  COOKIE_SECURE: false,
  COOKIE_SAMESITE: 'lax',
  COOKIE_DOMAIN: '',
};

interface RevokeCallArg {
  readonly where: { readonly familyId: string; readonly revokedAt: null };
  readonly data: { readonly revokedAt: Date };
}

function createConfigMock(
  overrides: Partial<
    Record<keyof ApiEnvConfig, string | number | boolean>
  > = {},
): ConfigService<ApiEnvConfig, true> {
  const values = { ...BASE_CONFIG, ...overrides };
  return {
    get: jest.fn((key: keyof ApiEnvConfig) => values[key] ?? ''),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

function createAccountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_ACCOUNT_ID,
    username: 'Elena_Bastion',
    email: 'elena@example.com',
    emailVerifiedAt: new Date(),
    mfaEnabled: false,
    passwordHash: 'hash',
    createdAt: new Date('2026-11-18T10:00:00.000Z'),
    ...overrides,
  };
}

function createInMemoryRedis(
  initialEntries: ReadonlyArray<readonly [string, string]> = [],
  initialSets: Readonly<Record<string, readonly string[]>> = {},
) {
  const store = new Map<string, string>(initialEntries);
  const sets = new Map<string, Set<string>>(
    Object.entries(initialSets).map(([k, v]) => [k, new Set(v)]),
  );
  const getString = jest.fn((key: string) =>
    Promise.resolve(store.get(key) ?? null),
  );
  const setStringEx = jest.fn((key: string, _ttl: number, value: string) => {
    store.set(key, value);
    return Promise.resolve();
  });
  const setJsonEx = jest.fn((key: string, _ttl: number, value: unknown) => {
    store.set(key, JSON.stringify(value));
    return Promise.resolve();
  });
  const getJson = jest.fn((key: string) => {
    const raw = store.get(key);
    return Promise.resolve(raw ? (JSON.parse(raw) as unknown) : null);
  });
  const incrementCounterWithTtl = jest.fn((key: string) => {
    const next = Number(store.get(key) ?? '0') + 1;
    store.set(key, String(next));
    return Promise.resolve(next);
  });
  const delKeys = jest.fn((...keys: string[]) => {
    let count = 0;
    for (const key of keys) {
      if (store.delete(key)) count += 1;
      sets.delete(key);
    }
    return Promise.resolve(count);
  });
  const addToSetWithTtl = jest.fn((key: string, member: string) => {
    const set = sets.get(key) ?? new Set<string>();
    set.add(member);
    sets.set(key, set);
    return Promise.resolve();
  });
  const getSetMembers = jest.fn((key: string) =>
    Promise.resolve(Array.from(sets.get(key) ?? [])),
  );
  const removeSetMembers = jest.fn((key: string, ...members: string[]) => {
    const set = sets.get(key);
    if (set) for (const member of members) set.delete(member);
    return Promise.resolve();
  });

  const redis = {
    getString,
    setStringEx,
    setJsonEx,
    getJson,
    incrementCounterWithTtl,
    delKeys,
    addToSetWithTtl,
    getSetMembers,
    removeSetMembers,
  } as unknown as RedisService;

  return {
    store,
    sets,
    redis,
    setJsonEx,
    delKeys,
    getSetMembers,
    incrementCounterWithTtl,
  };
}

function createAuthService(params: {
  readonly prismaMock: PrismaService;
  readonly redisMock: RedisService;
  readonly configMock: ConfigService<ApiEnvConfig, true>;
  readonly crypto?: CryptoService;
  readonly sessionService?: SessionService;
  readonly otpService?: OtpService;
}): AuthService {
  const crypto = params.crypto ?? new CryptoService(params.configMock);
  const sessionService =
    params.sessionService ??
    new SessionService(params.redisMock, crypto, params.configMock);
  const otpService =
    params.otpService ??
    new OtpService(params.redisMock, crypto, params.configMock);
  const logger = new StructuredLoggerService();
  const accountRepo = new AccountRepository(params.prismaMock);
  const authTokenRepo = new AuthTokenRepository(params.prismaMock);
  const outboxPublisher = new AuthOutboxPublisher(crypto);
  const sessionIssuer = new AccountSessionIssuer(
    authTokenRepo,
    crypto,
    sessionService,
    params.configMock,
  );

  return new AuthService(
    new CredentialsAuthService(
      accountRepo,
      params.redisMock,
      crypto,
      sessionService,
      otpService,
      sessionIssuer,
      outboxPublisher,
      params.configMock,
      logger,
    ),
    new TokenRefreshService(
      accountRepo,
      authTokenRepo,
      params.redisMock,
      crypto,
      sessionService,
      sessionIssuer,
      logger,
    ),
    new AccountRecoveryService(
      accountRepo,
      sessionService,
      otpService,
      outboxPublisher,
    ),
    new SessionManagementService(
      accountRepo,
      authTokenRepo,
      sessionService,
      params.configMock,
      logger,
      new AppActivityTracker(),
      params.redisMock,
    ),
    new AccountGdprService(
      accountRepo,
      params.redisMock,
      crypto,
      sessionService,
    ),
  );
}

describe('AuthService & OtpService enterprise IAM behaviors', () => {
  it('revokes both Postgres token family and active Redis sessions when a revoked refresh token is reused', async () => {
    const revokeCalls: RevokeCallArg[] = [];
    const prismaMock = {
      refreshToken: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tok-1',
          accountId: TEST_ACCOUNT_ID,
          familyId: 'fam-99',
          expiresAt: new Date(Date.now() + 60_000),
          revokedAt: new Date(Date.now() - 5_000),
          account: createAccountRow({ emailVerifiedAt: null }),
        }),
        updateMany: jest.fn((arg: RevokeCallArg) => {
          revokeCalls.push(arg);
          return Promise.resolve({ count: 2 });
        }),
      },
    } as unknown as PrismaService;
    const { redis, getSetMembers, delKeys } = createInMemoryRedis([], {
      [`account_sessions:${TEST_ACCOUNT_ID}`]: ['sidhash-1', 'sidhash-2'],
    });
    const service = createAuthService({
      prismaMock,
      redisMock: redis,
      configMock: createConfigMock(),
    });

    await expect(service.refresh('stolen-token-value')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(revokeCalls).toHaveLength(1);
    expect(revokeCalls[0]?.where).toEqual({
      familyId: 'fam-99',
      revokedAt: null,
    });
    expect(getSetMembers).toHaveBeenCalledWith(
      `account_sessions:${TEST_ACCOUNT_ID}`,
    );
    expect(delKeys).toHaveBeenCalledWith(
      'sess:sidhash-1',
      'sess:sidhash-2',
      `account_sessions:${TEST_ACCOUNT_ID}`,
    );
  });

  it('runs Argon2id timing shield on unknown login email and issues MFA_PENDING without RefreshToken when mfaEnabled=true', async () => {
    const accountFindUnique = jest.fn().mockResolvedValueOnce(null);
    const refreshCreate = jest.fn();
    const { redis, incrementCounterWithTtl } = createInMemoryRedis();
    const prismaMock = {
      account: { findUnique: accountFindUnique },
      refreshToken: { create: refreshCreate },
    } as unknown as PrismaService;
    const service = createAuthService({
      prismaMock,
      redisMock: redis,
      configMock: createConfigMock(),
    });

    await service.onModuleInit();
    const startedAt = performance.now();
    await expect(
      service.login(
        { email: 'missing@example.com', password: 'wrong-password' },
        '127.0.0.1',
      ),
    ).rejects.toThrow(UnauthorizedException);
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(5);
    expect(incrementCounterWithTtl).toHaveBeenCalledWith(
      expect.stringMatching(/^login_fail:/),
      300,
    );
    expect(incrementCounterWithTtl).toHaveBeenCalledWith(
      expect.stringMatching(/^login_fail_email:/),
      300,
    );

    const passwordHash = await argon2.hash('correct-password-123', {
      type: argon2.argon2id,
    });
    accountFindUnique.mockResolvedValueOnce(
      createAccountRow({
        mfaEnabled: true,
        passwordHash,
        totpSecretEncrypted: 'v1:encrypted',
        passkeys: [],
      }),
    );
    const outcome = await service.login(
      { email: 'elena@example.com', password: 'correct-password-123' },
      '127.0.0.1',
    );
    expect(outcome.session.sessionState).toBe('MFA_PENDING');
    expect(outcome.session.mfaMethods).toEqual(['totp', 'backup_code']);
    expect(outcome.refreshToken).toBeNull();
    expect(refreshCreate).not.toHaveBeenCalled();
  });

  it('invalidates a 6-digit OTP after 3 failed attempts and enforces single-use consumption', async () => {
    const configMock = createConfigMock();
    const { redis } = createInMemoryRedis();
    const otpService = new OtpService(
      redis,
      new CryptoService(configMock),
      configMock,
    );

    const { code } = await otpService.issueOtp('reset', 'kael@example.com');
    const wrongCode = code === '000000' ? '111111' : '000000';
    expect(
      await otpService.verifyAndConsumeOtp(
        'reset',
        'kael@example.com',
        wrongCode,
      ),
    ).toBe(false);
    expect(
      await otpService.verifyAndConsumeOtp(
        'reset',
        'kael@example.com',
        wrongCode,
      ),
    ).toBe(false);
    expect(
      await otpService.verifyAndConsumeOtp(
        'reset',
        'kael@example.com',
        wrongCode,
      ),
    ).toBe(false);
    expect(
      await otpService.verifyAndConsumeOtp('reset', 'kael@example.com', code),
    ).toBe(false);

    const fresh = await otpService.issueOtp('verify', 'kael@example.com');
    expect(
      await otpService.verifyAndConsumeOtp(
        'verify',
        'kael@example.com',
        fresh.code,
      ),
    ).toBe(true);
    expect(
      await otpService.verifyAndConsumeOtp(
        'verify',
        'kael@example.com',
        fresh.code,
      ),
    ).toBe(false);
  });

  it('serves concurrent multi-tab refresh within the 10s grace window without revoking the token family', async () => {
    const familyId = '550e8400-e29b-41d4-a716-446655440099';
    let revokedAt: Date | null = null;
    const markRevoked = () => {
      revokedAt = new Date();
      return Promise.resolve({ count: 1 });
    };
    const txClient = {
      refreshToken: {
        updateMany: markRevoked,
        create: () => Promise.resolve(),
      },
    };
    const prismaMock = {
      refreshToken: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            id: 'tok-1',
            accountId: TEST_ACCOUNT_ID,
            familyId,
            expiresAt: new Date(Date.now() + 86_400_000),
            revokedAt,
            account: createAccountRow(),
          }),
        ),
        updateMany: jest.fn(markRevoked),
      },
      $transaction: jest.fn((fn: (tx: typeof txClient) => Promise<boolean>) =>
        fn(txClient),
      ),
    } as unknown as PrismaService;
    const { redis } = createInMemoryRedis();
    const service = createAuthService({
      prismaMock,
      redisMock: redis,
      configMock: createConfigMock(),
    });

    const first = await service.refresh('tab-1-refresh-token-value');
    expect(first.refreshToken).toBeTruthy();
    const concurrent = await service.refresh('tab-1-refresh-token-value');
    expect(concurrent.refreshToken).toBe(first.refreshToken);
    expect(concurrent.sessionSid).toBe(first.sessionSid);
    expect(concurrent.session.account.username).toBe('Elena_Bastion');
  });

  it('uses __Host-/__Secure- cookies in HTTPS and manages active sessions + LGPD export', async () => {
    const prodConfig = createConfigMock({ COOKIE_SECURE: true });
    const currentFamilyId = '550e8400-e29b-41d4-a716-446655440001';
    const otherFamilyId = '550e8400-e29b-41d4-a716-446655440002';
    const sessionJson = (sidHash: string, familyId: string) =>
      JSON.stringify({
        sidHash,
        accountId: TEST_ACCOUNT_ID,
        username: 'Elena_Bastion',
        familyId,
        state: 'AUTHENTICATED',
        mfaMethods: [],
        createdAt: new Date().toISOString(),
      });
    const { redis, store } = createInMemoryRedis(
      [
        ['sess:sid-current', sessionJson('sid-current', currentFamilyId)],
        ['sess:sid-other', sessionJson('sid-other', otherFamilyId)],
      ],
      {
        [`account_sessions:${TEST_ACCOUNT_ID}`]: ['sid-current', 'sid-other'],
      },
    );
    const crypto = new CryptoService(prodConfig);
    const sessionService = new SessionService(redis, crypto, prodConfig);
    expect(sessionService.getCookieNames()).toMatchObject({
      sessionCookieName: '__Host-covenant_session',
      refreshCookieName: '__Secure-covenant_refresh',
      oauthBindCookieName: '__Secure-covenant_oauth_bind',
    });

    const prismaMock = {
      refreshToken: {
        findMany: jest.fn().mockResolvedValue([
          {
            familyId: currentFamilyId,
            createdAt: new Date('2026-11-20T10:00:00.000Z'),
            expiresAt: new Date('2026-11-27T10:00:00.000Z'),
          },
          {
            familyId: otherFamilyId,
            createdAt: new Date('2026-11-19T10:00:00.000Z'),
            expiresAt: new Date('2026-11-26T10:00:00.000Z'),
          },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      account: {
        findUnique: jest.fn().mockResolvedValue(
          createAccountRow({
            emailVerifiedAt: null,
            passwordHash: 'argon2-secret-never-exported',
            oauthAccounts: [],
            passkeys: [],
            characters: [
              {
                id: '550e8400-e29b-41d4-a716-446655440011',
                name: 'Kael',
                originKey: 'highlands',
                level: 1,
                createdAt: new Date('2026-11-20T10:00:00.000Z'),
              },
            ],
          }),
        ),
      },
      book: { findMany: jest.fn().mockResolvedValue([]) },
      devkitAgentThread: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = createAuthService({
      prismaMock,
      redisMock: redis,
      configMock: prodConfig,
      crypto,
      sessionService,
    });

    const active = await service.listActiveSessions(
      TEST_ACCOUNT_ID,
      currentFamilyId,
    );
    expect(active.sessions).toHaveLength(2);
    expect(active.sessions[0]?.isCurrent).toBe(true);
    expect(active.sessions[1]?.isCurrent).toBe(false);

    const revoked = await service.revokeOtherSessions(
      TEST_ACCOUNT_ID,
      currentFamilyId,
    );
    expect(revoked.revokedCount).toBe(1);
    expect(store.has('sess:sid-other')).toBe(false);
    expect(store.has('sess:sid-current')).toBe(true);

    const exported = await service.exportAccountData(TEST_ACCOUNT_ID);
    expect(exported.account.username).toBe('Elena_Bastion');
    expect(exported.characters).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toContain(
      'argon2-secret-never-exported',
    );
  });

  it('does not overwrite or delete an existing verification OTP when register() fails with P2002', async () => {
    const { redis, setJsonEx, delKeys } = createInMemoryRedis();
    const prismaMock = {
      $transaction: jest.fn(() =>
        Promise.reject(
          new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed on email',
            { code: 'P2002', clientVersion: '6.19.3' },
          ),
        ),
      ),
    } as unknown as PrismaService;
    const configMock = createConfigMock();
    const crypto = new CryptoService(configMock);
    const otpService = new OtpService(redis, crypto, configMock);
    const service = createAuthService({
      prismaMock,
      redisMock: redis,
      configMock,
      crypto,
      otpService,
    });

    const existingOtp = await otpService.issueOtp(
      'verify',
      'pending@example.com',
    );
    setJsonEx.mockClear();
    delKeys.mockClear();

    await expect(
      service.register(
        {
          username: 'Kael_Citadel',
          email: 'pending@example.com',
          password: 'Password1234!',
        },
        null,
      ),
    ).rejects.toThrow(ConflictException);
    expect(setJsonEx).not.toHaveBeenCalled();
    expect(delKeys).not.toHaveBeenCalled();
    expect(
      await otpService.verifyAndConsumeOtp(
        'verify',
        'pending@example.com',
        existingOtp.code,
      ),
    ).toBe(true);
  });

  it('blocks OTP verification after 3 concurrent failed attempts and allows a single winner on valid code races', async () => {
    const configMock = createConfigMock();
    const { redis, incrementCounterWithTtl, delKeys } = createInMemoryRedis();
    const otpService = new OtpService(
      redis,
      new CryptoService(configMock),
      configMock,
    );

    const issued = await otpService.issueOtp('verify', 'race@example.com');
    const wrongCode = issued.code === '000000' ? '111111' : '000000';
    const concurrentResults = await Promise.all([
      otpService.verifyAndConsumeOtp('verify', 'race@example.com', wrongCode),
      otpService.verifyAndConsumeOtp('verify', 'race@example.com', wrongCode),
      otpService.verifyAndConsumeOtp('verify', 'race@example.com', wrongCode),
      otpService.verifyAndConsumeOtp('verify', 'race@example.com', issued.code),
    ]);
    expect(concurrentResults).toEqual([false, false, false, false]);
    expect(incrementCounterWithTtl).toHaveBeenCalledTimes(4);
    expect(delKeys).toHaveBeenCalled();

    const single = await otpService.issueOtp('verify', 'single@example.com');
    const outcomes = await Promise.all([
      otpService.verifyAndConsumeOtp(
        'verify',
        'single@example.com',
        single.code,
      ),
      otpService.verifyAndConsumeOtp(
        'verify',
        'single@example.com',
        single.code,
      ),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(outcomes.filter((v) => !v)).toHaveLength(1);
  });

  it('deletes account permanently (LGPD)', async () => {
    const accountDelete = jest.fn().mockResolvedValue({ id: TEST_ACCOUNT_ID });
    const bookDeleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const tx = {
      account: { delete: accountDelete },
      book: { deleteMany: bookDeleteMany },
    };
    const prismaMock = {
      ...tx,
      book: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: bookDeleteMany,
      },
      character: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    } as unknown as PrismaService;
    const { redis, store, delKeys } = createInMemoryRedis(
      [['sess:sid-1', JSON.stringify({ accountId: TEST_ACCOUNT_ID })]],
      { [`account_sessions:${TEST_ACCOUNT_ID}`]: ['sid-1'] },
    );
    const service = createAuthService({
      prismaMock,
      redisMock: redis,
      configMock: createConfigMock(),
    });

    const deleted = await service.deleteAccount(
      TEST_ACCOUNT_ID,
      'raw-sid-at-least-twenty-chars',
      'raw-refresh-token-value',
    );
    expect(deleted.message).toContain('LGPD');
    expect(accountDelete).toHaveBeenCalledWith({
      where: { id: TEST_ACCOUNT_ID },
    });
    expect(delKeys).toHaveBeenCalled();
    expect(store.has('sess:sid-1')).toBe(false);
  });
});

describe('OtpService.reserveIssuance (limite por e-mail)', () => {
  function buildOtpService() {
    const configMock = createConfigMock();
    const { redis } = createInMemoryRedis();
    return new OtpService(redis, new CryptoService(configMock), configMock);
  }

  it('libera um código e segura o próximo pedido dentro da janela de 60 s', async () => {
    const otpService = buildOtpService();
    expect(await otpService.reserveIssuance('reset', 'kael@example.com')).toBe(
      true,
    );
    expect(await otpService.reserveIssuance('reset', 'kael@example.com')).toBe(
      false,
    );
    expect(await otpService.reserveIssuance('verify', 'kael@example.com')).toBe(
      true,
    );
    expect(await otpService.reserveIssuance('reset', 'outro@example.com')).toBe(
      true,
    );
  });

  it('não reemite código enquanto as tentativas do código atual estão esgotadas', async () => {
    const otpService = buildOtpService();
    const { code } = await otpService.issueOtp('reset', 'kael@example.com');
    const wrongCode = code === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await otpService.verifyAndConsumeOtp(
        'reset',
        'kael@example.com',
        wrongCode,
      );
    }
    expect(await otpService.reserveIssuance('reset', 'kael@example.com')).toBe(
      false,
    );
  });
});
