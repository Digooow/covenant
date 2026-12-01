import { OutboxStatus } from '@prisma/client';
import { createDeepPrismaMock } from '../../testing/prisma-mock.helper';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import { MfaTotpRepository } from './mfa-totp.repository';

describe('MfaTotpRepository (jest-mock-extended)', () => {
  const accountId = '550e8400-e29b-41d4-a716-446655440000';

  it('loads TOTP state, contact, challenge, and disable projections via strict select', async () => {
    const prisma = createDeepPrismaMock();
    prisma.account.findUnique.mockResolvedValueOnce({
      email: 'elena@covenant.dev',
      mfaEnabled: true,
      totpSecretEncrypted: 'v1:secret',
    } as never);
    prisma.account.findUnique.mockResolvedValueOnce({
      email: 'elena@covenant.dev',
      username: 'Elena_Bastion',
    } as never);
    prisma.account.findUnique.mockResolvedValueOnce(null);
    prisma.account.findUnique.mockResolvedValueOnce(null);

    const repo = new MfaTotpRepository(prisma);
    expect(await repo.findTotpSetupState(accountId)).toMatchObject({
      mfaEnabled: true,
    });
    expect(await repo.findAccountContact(accountId)).toEqual({
      email: 'elena@covenant.dev',
      username: 'Elena_Bastion',
    });
    expect(await repo.findForMfaChallenge(accountId)).toBeNull();
    expect(await repo.findForTotpDisable(accountId)).toBeNull();
    expect(prisma.account.findUnique).toHaveBeenCalledTimes(4);
  });

  it('enables and disables TOTP atomically with backup codes and OutboxEvent', async () => {
    const prisma = createDeepPrismaMock();
    prisma.$transaction.mockImplementation((fn) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)(prisma),
    );
    prisma.account.update.mockResolvedValue({} as never);
    prisma.mfaBackupCode.deleteMany.mockResolvedValue({ count: 8 });
    prisma.mfaBackupCode.createMany.mockResolvedValue({ count: 8 });
    prisma.outboxEvent.create.mockResolvedValue({} as never);

    const repo = new MfaTotpRepository(prisma);
    const outboxEvent: AuthOutboxCreateInput = {
      id: 'evt-1',
      aggregateType: 'Account',
      aggregateId: accountId,
      eventType: 'covenant.notifications.email.v1',
      payload: { template: 'security_alert' },
      status: OutboxStatus.PENDING,
    };

    await repo.enableTotpWithBackupCodesAndOutbox({
      accountId,
      secretEncrypted: 'v1:enc',
      codeHashes: ['h1', 'h2'],
      outboxEvent,
    });

    expect(prisma.mfaBackupCode.createMany).toHaveBeenCalledWith({
      data: [
        { accountId, codeHash: 'h1' },
        { accountId, codeHash: 'h2' },
      ],
    });
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: outboxEvent,
    });

    await repo.disableTotpAndOutbox({ accountId, outboxEvent });
    expect(prisma.account.update).toHaveBeenLastCalledWith({
      where: { id: accountId },
      data: { mfaEnabled: false, totpSecretEncrypted: null },
    });
  });

  it('consumes backup code atomically only when unused row matches and updateMany claims 1 row', async () => {
    const prisma = createDeepPrismaMock();
    const repo = new MfaTotpRepository(prisma);

    prisma.mfaBackupCode.findFirst.mockResolvedValueOnce(null);
    expect(await repo.consumeUnusedBackupCode(accountId, 'hash-missing')).toBe(
      false,
    );
    expect(prisma.mfaBackupCode.updateMany).not.toHaveBeenCalled();

    prisma.mfaBackupCode.findFirst.mockResolvedValueOnce({
      id: 'bk-1',
    } as never);
    prisma.mfaBackupCode.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repo.consumeUnusedBackupCode(accountId, 'hash-race')).toBe(
      false,
    );

    prisma.mfaBackupCode.findFirst.mockResolvedValueOnce({
      id: 'bk-2',
    } as never);
    prisma.mfaBackupCode.updateMany.mockResolvedValueOnce({ count: 1 });
    expect(await repo.consumeUnusedBackupCode(accountId, 'hash-ok')).toBe(true);
  });
});
