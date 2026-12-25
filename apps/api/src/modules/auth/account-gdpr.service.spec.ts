import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { WORLD_MAP_IDS } from '@covenant/shared';
import type { CryptoService } from '../../common/security/crypto.service';
import type { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { PrismaService } from '../../infra/prisma.service';
import type { RedisService } from '../../infra/redis.service';
import type { S3ObjectStorageAdapter } from '../../infra/s3-object-storage.adapter';
import { buildLastPositionKey } from '../world/world-last-position.store';
import { AccountGdprService } from './account-gdpr.service';
import { REAUTH_MESSAGES } from './account-deletion-reauth.util';
import { AccountRepository } from './account.repository';
import type { MfaTotpRepository } from './mfa-totp.repository';
import type { SessionService } from './session.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';

function bookRows(count: number, offset: number) {
  return Array.from({ length: count }, (_, index) => {
    const n = String(offset + index).padStart(4, '0');
    return { id: `book-${n}`, contentKey: `books/${n}.md` };
  });
}

describe('Exclusão LGPD (AccountGdprService)', () => {
  it('collects every book content key past the first page of 200', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValueOnce(bookRows(200, 0))
      .mockResolvedValueOnce(bookRows(51, 200));
    const repository = new AccountRepository({
      book: { findMany },
    } as unknown as PrismaService);

    const keys =
      await repository.findUnpublishedBookContentKeysByAccount(ACCOUNT_ID);

    expect(keys).toHaveLength(251);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          authorAccountId: ACCOUNT_ID,
          status: { not: 'PUBLISHED' },
          id: { gt: 'book-0199' },
        },
      }),
    );
  });

  it('deletes the world positions under the same key the world store writes, and every unpublished S3 object', async () => {
    const delKeys = jest.fn().mockResolvedValue(1);
    const deleteObject = jest.fn().mockResolvedValue(undefined);
    const bookKeys = bookRows(251, 0).map((row) => row.contentKey);
    const service = new AccountGdprService(
      {
        findUnpublishedBookContentKeysByAccount: jest
          .fn()
          .mockResolvedValue(bookKeys),
        findCharacterIdsByAccount: jest.fn().mockResolvedValue([CHARACTER_ID]),
        deleteAccountById: jest.fn().mockResolvedValue(true),
      } as unknown as AccountRepository,
      { delKeys } as unknown as RedisService,
      {
        sha256Hex: (value: string) => `sha:${value}`,
      } as unknown as CryptoService,
      {
        revokeByRawSid: jest.fn(),
        revokeAllForAccount: jest.fn(),
      } as unknown as SessionService,
      undefined,
      {
        isEnabled: () => true,
        getSavesBucket: () => 'saves',
        deleteObject,
      } as unknown as S3ObjectStorageAdapter,
    );

    await service.deleteAccount(ACCOUNT_ID);

    expect(delKeys.mock.calls[0]).toEqual(
      expect.arrayContaining(
        WORLD_MAP_IDS.map((mapId) => buildLastPositionKey(mapId, ACCOUNT_ID)),
      ),
    );
    expect(delKeys.mock.calls[0]).toContain(
      `world:last-position:{porto-alvor}:${ACCOUNT_ID}`,
    );
    expect(deleteObject).toHaveBeenCalledTimes(251);
  });
  it('deletes the per-account Redis keys outside the sessions', async () => {
    const harness = buildHarness();

    await harness.service.deleteAccount(ACCOUNT_ID);

    const deletedKeys = harness.delKeys.mock.calls[0] as string[];
    expect(deletedKeys).toEqual(
      expect.arrayContaining([
        `totp_setup:${ACCOUNT_ID}`,
        `webauthn_reg:${ACCOUNT_ID}`,
        `mfa_fail:${ACCOUNT_ID}`,
        `account_delete_fail:${ACCOUNT_ID}`,
        `combat:match:${ACCOUNT_ID}`,
        `craft:pending:${CHARACTER_ID}`,
      ]),
    );
    expect(
      deletedKeys.filter((key) =>
        key.startsWith(`ai:devkit:budget:${ACCOUNT_ID}:`),
      ),
    ).toHaveLength(2);
  });

  it('still revokes the sessions and writes the audit row when Redis cleanup fails', async () => {
    const harness = buildHarness();
    harness.delKeys.mockRejectedValue(new Error('redis down'));

    const result = await harness.service.deleteAccount(ACCOUNT_ID, 'raw-sid');

    expect(result.message).toContain('LGPD');

    expect(harness.revokeAllForAccount).toHaveBeenCalledWith(ACCOUNT_ID);
    expect(harness.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'lgpd.account.delete',
        outcome: 'SUCCESS',
      }),
    );
    expect(harness.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('"redis"'),
      expect.objectContaining({ errorCode: 'LGPD_CLEANUP_STEP_FAILED' }),
    );
  });

  it('still deletes the Redis keys when revoking the sessions fails', async () => {
    const harness = buildHarness();
    harness.revokeAllForAccount.mockRejectedValue(new Error('redis timeout'));

    await harness.service.deleteAccount(ACCOUNT_ID);

    expect(harness.delKeys).toHaveBeenCalledTimes(1);
    expect(harness.record).toHaveBeenCalledTimes(1);
  });
});

describe('Exclusão por HTTP exige reautenticação (confirmAndDeleteAccount)', () => {
  const RECENT_LOGIN = new Date().toISOString();

  it('não apaga nada quando o nome confirmado não confere', async () => {
    const harness = buildHarness({ sessionAccountId: ACCOUNT_ID });

    await expect(
      harness.service.confirmAndDeleteAccount({
        accountId: ACCOUNT_ID,
        input: { confirmUsername: 'OutraConta' },
        rawSid: 'raw-sid-with-enough-length',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(harness.deleteAccountById).not.toHaveBeenCalled();
  });

  it('apaga uma conta sem senha nem TOTP quando a sessão da própria conta é recente', async () => {
    const harness = buildHarness({ sessionAccountId: ACCOUNT_ID });

    const result = await harness.service.confirmAndDeleteAccount({
      accountId: ACCOUNT_ID,
      input: { confirmUsername: 'kaelnorte' },
      rawSid: 'raw-sid-with-enough-length',
    });

    expect(result.message).toContain('LGPD');
    expect(harness.deleteAccountById).toHaveBeenCalledWith(ACCOUNT_ID);
    expect(harness.getSessionByRawSid).toHaveBeenCalledWith(
      'raw-sid-with-enough-length',
    );
  });

  it('ignora a sessão recente de outra conta e pede novo login', async () => {
    const harness = buildHarness({ sessionAccountId: 'outra-conta' });

    await expect(
      harness.service.confirmAndDeleteAccount({
        accountId: ACCOUNT_ID,
        input: { confirmUsername: 'KaelNorte' },
        rawSid: 'raw-sid-with-enough-length',
      }),
    ).rejects.toThrow(REAUTH_MESSAGES.loginAgain);
    expect(harness.deleteAccountById).not.toHaveBeenCalled();
  });

  it('falha fechada sem o repositório de reautenticação', async () => {
    const harness = buildHarness({ withTotpRepository: false });

    await expect(
      harness.service.confirmAndDeleteAccount({
        accountId: ACCOUNT_ID,
        input: { confirmUsername: 'KaelNorte' },
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(harness.deleteAccountById).not.toHaveBeenCalled();
  });

  function buildHarness(
    options: {
      readonly sessionAccountId?: string;
      readonly withTotpRepository?: boolean;
    } = {},
  ) {
    const deleteAccountById = jest.fn().mockResolvedValue(true);
    const getSessionByRawSid = jest.fn().mockResolvedValue(
      options.sessionAccountId
        ? {
            accountId: options.sessionAccountId,
            familyId: 'family-1',
            createdAt: RECENT_LOGIN,
          }
        : null,
    );
    // O login real da família é o que vale, não o createdAt da sessão.
    const getFamilyAuthenticatedAt = jest.fn().mockResolvedValue(RECENT_LOGIN);
    const totpRepository = {
      findForTotpDisable: jest.fn().mockResolvedValue({
        id: ACCOUNT_ID,
        username: 'KaelNorte',
        email: 'kael@covenant.dev',
        passwordHash: null,
        mfaEnabled: false,
        totpSecretEncrypted: null,
      }),
    } as unknown as MfaTotpRepository;
    const service = new AccountGdprService(
      {
        findUnpublishedBookContentKeysByAccount: jest
          .fn()
          .mockResolvedValue([]),
        findCharacterIdsByAccount: jest.fn().mockResolvedValue([CHARACTER_ID]),
        deleteAccountById,
      } as unknown as AccountRepository,
      { delKeys: jest.fn().mockResolvedValue(1) } as unknown as RedisService,
      {
        sha256Hex: (value: string) => `sha:${value}`,
      } as unknown as CryptoService,
      {
        getSessionByRawSid,
        getFamilyAuthenticatedAt,
        revokeByRawSid: jest.fn().mockResolvedValue(undefined),
        revokeAllForAccount: jest.fn().mockResolvedValue(undefined),
      } as unknown as SessionService,
      undefined,
      undefined,
      undefined,
    );
    if (options.withTotpRepository !== false) {
      Object.assign(service, { totpRepository });
    }
    return { service, deleteAccountById, getSessionByRawSid };
  }
});

function buildHarness() {
  const delKeys = jest.fn().mockResolvedValue(1);
  const revokeAllForAccount = jest.fn().mockResolvedValue(undefined);
  const record = jest.fn().mockResolvedValue(undefined);
  const emitEvent = jest.fn();
  const service = new AccountGdprService(
    {
      findUnpublishedBookContentKeysByAccount: jest.fn().mockResolvedValue([]),
      findCharacterIdsByAccount: jest.fn().mockResolvedValue([CHARACTER_ID]),
      deleteAccountById: jest.fn().mockResolvedValue(true),
    } as unknown as AccountRepository,
    { delKeys } as unknown as RedisService,
    {
      sha256Hex: (value: string) => `sha:${value}`,
    } as unknown as CryptoService,
    {
      revokeByRawSid: jest.fn().mockResolvedValue(undefined),
      revokeAllForAccount,
    } as unknown as SessionService,
    { record } as unknown as AuditTrailService,
    undefined,
    { emitEvent } as unknown as StructuredLoggerService,
  );
  return { service, delKeys, revokeAllForAccount, record, emitEvent };
}
