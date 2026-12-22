import { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../infra/prisma.service';
import type { RedisService } from '../../infra/redis.service';
import { SessionService } from '../../modules/auth/session.service';
import type { AccountRepository } from '../../modules/auth/account.repository';
import { AccountGdprService } from '../../modules/auth/account-gdpr.service';
import { CryptoService } from '../security/crypto.service';
import { AuditTrailService } from './audit-trail.service';
import { StructuredLoggerService } from './structured-logger.service';

describe('AuditTrailService', () => {
  it('persists sanitized audit entry and emits structured log', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'audit-1' });
    const prisma = { auditLog: { create } } as unknown as PrismaService;
    const emitEvent = jest.fn();
    const logger = {
      emitEvent,
      debug: jest.fn(),
    } as unknown as StructuredLoggerService;

    const service = new AuditTrailService(prisma, logger);
    await service.record({
      actorAccountId: 'account-1',
      actorRole: 'PLAYER',
      action: 'lgpd.account.delete',
      resource: 'account:account-1',
      outcome: 'SUCCESS',
      metadata: { token: 'secret-value', reason: 'user-request' },
    });

    expect(create).toHaveBeenCalledTimes(1);
    const callArg = create.mock.calls[0] as unknown as [
      {
        data: {
          actorAccountId: string | null;
          actorRole: string;
          action: string;
          outcome: string;
          metadata: Record<string, unknown>;
        };
      },
    ];
    expect(callArg[0].data.actorAccountId).toBe('account-1');
    expect(callArg[0].data.actorRole).toBe('PLAYER');
    expect(callArg[0].data.action).toBe('lgpd.account.delete');
    expect(callArg[0].data.outcome).toBe('SUCCESS');
    expect(callArg[0].data.metadata).toEqual({
      token: '[REDACTED]',
      reason: 'user-request',
    });
    expect(emitEvent).toHaveBeenCalled();
  });

  it('audits LGPD export and deletion in AccountGdprService with pseudonymized resource and preserved actorRole', async () => {
    const accountId = '550e8400-e29b-41d4-a716-446655440000';
    const createAudit = jest.fn().mockResolvedValue({ id: 'audit-2' });
    const prismaMock = {
      auditLog: { create: createAudit },
    } as unknown as PrismaService;
    const logger = {
      emitEvent: jest.fn(),
      debug: jest.fn(),
    } as unknown as StructuredLoggerService;
    const auditTrail = new AuditTrailService(prismaMock, logger);

    const configMock = {
      get: jest.fn((key: keyof ApiEnvConfig) => {
        if (key === 'APP_ENCRYPTION_KEY') {
          return '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        }
        if (key === 'SESSION_TTL_SEC') {
          return 900;
        }
        return '';
      }),
    } as unknown as ConfigService<ApiEnvConfig, true>;

    const crypto = new CryptoService(configMock);
    const redisMock = {
      getSetMembers: jest.fn().mockResolvedValue([]),
      removeSetMembers: jest.fn().mockResolvedValue(undefined),
      delKeys: jest.fn().mockResolvedValue(0),
    } as unknown as RedisService;
    const sessionService = new SessionService(redisMock, crypto, configMock);

    const accountSnapshot = {
      id: accountId,
      username: 'Valiant_Admin',
      email: 'warden@covenant.dev',
      emailVerifiedAt: new Date('2026-11-20T00:00:00.000Z'),
      mfaEnabled: false,
      role: 'ADMIN' as const,
      passwordHash: null,
      lastMapId: 'covenant-haven',
      lastX: 120,
      lastY: 200,
      createdAt: new Date('2026-11-20T00:00:00.000Z'),
      oauthAccounts: [],
      passkeys: [],
      characters: [],
    };
    const repoMock = {
      findExportSnapshotById: jest.fn().mockResolvedValue(accountSnapshot),
      findUnpublishedBookContentKeysByAccount: jest.fn().mockResolvedValue([]),
      deleteAccountById: jest.fn().mockResolvedValue(true),
    } as unknown as AccountRepository;

    const gdpr = new AccountGdprService(
      repoMock,
      redisMock,
      crypto,
      sessionService,
      auditTrail,
    );

    await gdpr.exportAccountData(accountId, 'ADMIN', 'trace-exp');
    await gdpr.deleteAccount(
      accountId,
      undefined,
      undefined,
      'ADMIN',
      'trace-del',
    );

    const expectedResource = `account_sha256:${crypto.sha256Hex(accountId)}`;
    const calls = createAudit.mock.calls as unknown as Array<
      [{ readonly data: Record<string, unknown> }]
    >;
    expect(calls[0]?.[0].data).toMatchObject({
      actorAccountId: accountId,
      actorRole: 'ADMIN',
      action: 'lgpd.account.export',
      resource: expectedResource,
      outcome: 'SUCCESS',
      traceId: 'trace-exp',
    });
    expect(calls[1]?.[0].data).toMatchObject({
      actorAccountId: null,
      actorRole: 'ADMIN',
      action: 'lgpd.account.delete',
      resource: expectedResource,
      outcome: 'SUCCESS',
      traceId: 'trace-del',
    });
  });
});
