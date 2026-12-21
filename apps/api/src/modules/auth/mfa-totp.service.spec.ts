import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from '../../common/security/crypto.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { PrismaService } from '../../infra/prisma.service';
import type { RedisService } from '../../infra/redis.service';
import { AccountSessionIssuer } from './account-session-issuer.service';
import { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import { AuthTokenRepository } from './auth-token.repository';
import { MfaTotpRepository } from './mfa-totp.repository';
import {
  MfaTotpService,
  computeTotpAtCounter,
  decodeBase32,
} from './mfa-totp.service';
import { SessionService } from './session.service';

function createConfigMock(): ConfigService<ApiEnvConfig, true> {
  return {
    get: jest.fn((key: keyof ApiEnvConfig) => {
      switch (key) {
        case 'APP_ENCRYPTION_KEY':
          return '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        case 'SESSION_TTL_SEC':
          return 900;
        case 'REFRESH_TTL_DAYS':
          return 7;
        case 'COOKIE_SECURE':
          return false;
        default:
          return '';
      }
    }),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('MfaTotpService (RFC 6238, AES-256-GCM, 8 backup codes & anti-replay)', () => {
  it('sets up TOTP QR code, encrypts secret with AES-256-GCM, generates 8 backup codes, and enforces TOTP anti-replay + backup single-use', async () => {
    const accountId = '550e8400-e29b-41d4-a716-446655440000';
    const redisStore = new Map<string, string>();
    const accountRow = {
      id: accountId,
      username: 'Elena_Bastion',
      email: 'elena@example.com',
      emailVerifiedAt: new Date(),
      mfaEnabled: false,
      totpSecretEncrypted: null as string | null,
      passwordHash: 'hash',
      lastMapId: 'covenant-haven',
      lastX: 400,
      lastY: 320,
      createdAt: new Date(),
    };
    const backupCodesDb: Array<{
      id: string;
      accountId: string;
      codeHash: string;
      usedAt: Date | null;
    }> = [];

    const redisMock = {
      getString: jest.fn((key: string) =>
        Promise.resolve(redisStore.get(key) ?? null),
      ),
      setStringEx: jest.fn((key: string, _ttl: number, value: string) => {
        redisStore.set(key, value);
        return Promise.resolve();
      }),
      setStringNxEx: jest.fn((key: string, _ttl: number, value: string) => {
        if (redisStore.has(key)) {
          return Promise.resolve(false);
        }
        redisStore.set(key, value);
        return Promise.resolve(true);
      }),
      delKeys: jest.fn((...keys: string[]) => {
        for (const k of keys) {
          redisStore.delete(k);
        }
        return Promise.resolve();
      }),
      setJsonEx: jest.fn((key: string, _ttl: number, value: unknown) => {
        redisStore.set(key, JSON.stringify(value));
        return Promise.resolve();
      }),
      getJson: jest.fn((key: string) => {
        const raw = redisStore.get(key);
        return Promise.resolve(raw ? (JSON.parse(raw) as unknown) : null);
      }),
      addToSetWithTtl: jest.fn().mockResolvedValue(undefined),
      incrementCounterWithTtl: jest.fn((key: string) => {
        const next = Number(redisStore.get(key) ?? '0') + 1;
        redisStore.set(key, String(next));
        return Promise.resolve(next);
      }),
      promoteSession: jest.fn(
        (input: {
          oldKey: string;
          newKey: string;
          expectedAccountId: string;
          expectedState: string;
          promotedValue: unknown;
        }) => {
          const raw = redisStore.get(input.oldKey);
          if (!raw) return Promise.resolve(false);
          const current = JSON.parse(raw) as {
            accountId?: string;
            state?: string;
          };
          if (
            current.accountId !== input.expectedAccountId ||
            current.state !== input.expectedState
          ) {
            return Promise.resolve(false);
          }
          redisStore.set(input.newKey, JSON.stringify(input.promotedValue));
          redisStore.delete(input.oldKey);
          return Promise.resolve(true);
        },
      ),
    } as unknown as RedisService;

    const prismaMock = {
      account: {
        findUnique: jest.fn(() => Promise.resolve(accountRow)),
        update: jest.fn(
          (arg: {
            data: { mfaEnabled: boolean; totpSecretEncrypted: string };
          }) => {
            accountRow.mfaEnabled = arg.data.mfaEnabled;
            accountRow.totpSecretEncrypted = arg.data.totpSecretEncrypted;
            return Promise.resolve(accountRow);
          },
        ),
      },
      mfaBackupCode: {
        deleteMany: jest.fn(() => {
          backupCodesDb.length = 0;
          return Promise.resolve({ count: 0 });
        }),
        createMany: jest.fn(
          (arg: { data: Array<{ accountId: string; codeHash: string }> }) => {
            for (const [idx, item] of arg.data.entries()) {
              backupCodesDb.push({
                id: `bc-${idx}`,
                accountId: item.accountId,
                codeHash: item.codeHash,
                usedAt: null,
              });
            }
            return Promise.resolve({ count: arg.data.length });
          },
        ),
        findFirst: jest.fn(
          (arg: { where: { codeHash: string; usedAt: null } }) => {
            const hit = backupCodesDb.find(
              (b) => b.codeHash === arg.where.codeHash && b.usedAt === null,
            );
            return Promise.resolve(hit ?? null);
          },
        ),
        updateMany: jest.fn((arg: { where: { id: string; usedAt: null } }) => {
          const hit = backupCodesDb.find(
            (b) => b.id === arg.where.id && b.usedAt === null,
          );
          if (!hit) {
            return Promise.resolve({ count: 0 });
          }
          hit.usedAt = new Date();
          return Promise.resolve({ count: 1 });
        }),
      },
      refreshToken: {
        create: jest.fn().mockResolvedValue({ id: 'rt-1' }),
      },
      outboxEvent: {
        create: jest.fn().mockResolvedValue({ id: 'ev-1' }),
      },
      $transaction: jest.fn(
        async (fn: (tx: PrismaService) => Promise<unknown>) => fn(prismaMock),
      ),
    } as unknown as PrismaService;

    const configMock = createConfigMock();
    const crypto = new CryptoService(configMock);
    const sessionService = new SessionService(redisMock, crypto, configMock);
    const totpService = new MfaTotpService(
      new MfaTotpRepository(prismaMock),
      redisMock,
      crypto,
      new AuthOutboxPublisher(crypto),
      new AccountSessionIssuer(
        new AuthTokenRepository(prismaMock),
        crypto,
        sessionService,
        configMock,
      ),
    );

    const setup = await totpService.initiateSetup(accountId);
    expect(setup.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(setup.otpauthUri).toContain(setup.secretBase32);

    const currentCounter = Math.floor(Date.now() / 1000 / 30);
    const validTotpCode = computeTotpAtCounter(
      decodeBase32(setup.secretBase32),
      currentCounter,
    );

    const enabled = await totpService.confirmEnable(
      accountId,
      validTotpCode,
      null,
    );
    expect(enabled.backupCodes).toHaveLength(8);
    expect(accountRow.mfaEnabled).toBe(true);
    expect(accountRow.totpSecretEncrypted).toMatch(/^v1:/);
    expect(backupCodesDb).toHaveLength(8);

    const { rawSid } = await sessionService.createSession({
      accountId,
      username: 'Elena_Bastion',
      familyId: '550e8400-e29b-41d4-a716-446655440099',
      state: 'MFA_PENDING',
      mfaMethods: ['totp', 'backup_code'],
    });

    await expect(
      totpService.verifyChallengeAndPromote(rawSid, accountId, {
        method: 'totp',
        code: validTotpCode,
      }),
    ).rejects.toThrow(UnauthorizedException);

    const firstBackup = enabled.backupCodes[0];
    if (!firstBackup) {
      throw new Error('Expected at least one generated backup code');
    }
    const promotedRes = await totpService.verifyChallengeAndPromote(
      rawSid,
      accountId,
      { method: 'backup_code', code: firstBackup },
    );
    expect(promotedRes.session.sessionState).toBe('AUTHENTICATED');
    expect(promotedRes.refreshToken).toBeTruthy();

    await expect(
      totpService.verifyChallengeAndPromote(rawSid, accountId, {
        method: 'backup_code',
        code: firstBackup,
      }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      totpService.confirmEnable(accountId, '123456', null),
    ).rejects.toThrow(BadRequestException);

    const nextCode = computeTotpAtCounter(
      decodeBase32(setup.secretBase32),
      currentCounter + 1,
    );
    await expect(
      totpService.disableTotp(accountId, { code: '000000' }, null),
    ).rejects.toThrow(UnauthorizedException);

    const disabled = await totpService.disableTotp(
      accountId,
      { code: nextCode },
      null,
    );
    expect(disabled.message).toContain('desativado');
    expect(accountRow.mfaEnabled).toBe(false);
  });
});
