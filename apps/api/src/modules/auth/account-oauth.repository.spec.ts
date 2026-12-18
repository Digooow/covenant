import { OutboxStatus, Prisma } from '@prisma/client';
import { createDeepPrismaMock } from '../../testing/prisma-mock.helper';
import { AccountOAuthRepository } from './account-oauth.repository';
import { MAX_OAUTH_ACCOUNTS_PER_ACCOUNT } from './account.repository';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';

describe('AccountOAuthRepository (jest-mock-extended)', () => {
  const accountId = '550e8400-e29b-41d4-a716-446655440000';

  it('queries linked Google accounts, creates links, and deletes Google links cleanly', async () => {
    const prisma = createDeepPrismaMock();
    prisma.accountOAuthAccount.findUnique.mockResolvedValueOnce({
      account: { id: accountId, username: 'Elena_Bastion' },
    } as never);
    prisma.accountOAuthAccount.findUnique.mockResolvedValueOnce({
      accountId,
    } as never);
    prisma.accountOAuthAccount.findFirst.mockResolvedValueOnce({
      id: 'oauth-row-1',
      providerAccountId: 'sub-1',
    } as never);
    prisma.accountOAuthAccount.create.mockResolvedValue({} as never);
    prisma.accountOAuthAccount.deleteMany.mockResolvedValue({ count: 1 });

    const repo = new AccountOAuthRepository(prisma);

    expect(await repo.findAccountByGoogleAccountId('sub-1')).toMatchObject({
      id: accountId,
    });
    expect(await repo.findOwnerByGoogleAccountId('sub-1')).toEqual({
      accountId,
    });
    expect(await repo.findGoogleLinkByAccountId(accountId)).toEqual({
      id: 'oauth-row-1',
      providerAccountId: 'sub-1',
    });

    expect(
      await repo.createGoogleLink({
        accountId,
        providerAccountId: 'sub-1',
        email: 'elena@covenant.dev',
      }),
    ).toBe('created');
    expect(prisma.accountOAuthAccount.create).toHaveBeenCalledWith({
      data: {
        accountId,
        provider: 'google',
        providerAccountId: 'sub-1',
        email: 'elena@covenant.dev',
      },
    });

    prisma.accountOAuthAccount.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.3',
      }),
    );
    expect(
      await repo.createGoogleLink({
        accountId,
        providerAccountId: 'sub-2',
        email: 'elena@covenant.dev',
      }),
    ).toBe('conflict');

    await repo.deleteGoogleLinks(accountId);
    expect(prisma.accountOAuthAccount.deleteMany).toHaveBeenCalledWith({
      where: { accountId, provider: 'google' },
    });
  });

  it('creates Google account with OutboxEvent, maps P2002 to conflict, and applies explicit take on unlink lookup', async () => {
    const prisma = createDeepPrismaMock();
    prisma.$transaction.mockImplementation((fn) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)(prisma),
    );
    const createdRow = {
      id: accountId,
      username: 'Elena_Bastion',
      email: 'elena@covenant.dev',
      emailVerifiedAt: new Date(),
      mfaEnabled: false,
      lastMapId: 'covenant-haven',
      lastX: 400,
      lastY: 320,
      createdAt: new Date(),
    };
    prisma.account.create.mockResolvedValueOnce(createdRow as never);
    prisma.accountOAuthAccount.create.mockResolvedValue({} as never);
    prisma.outboxEvent.create.mockResolvedValue({} as never);

    const repo = new AccountOAuthRepository(prisma);
    const outboxEvent: AuthOutboxCreateInput = {
      id: 'evt-oauth',
      aggregateType: 'Account',
      aggregateId: accountId,
      eventType: 'covenant.world.events.v1',
      payload: { eventType: 'account.registered' },
      status: OutboxStatus.PENDING,
    };

    const created = await repo.createGoogleAccountWithOutbox({
      accountId,
      username: 'Elena_Bastion',
      providerAccountId: 'sub-1',
      email: 'elena@covenant.dev',
      outboxEvent,
    });
    expect(created).toEqual({ status: 'created', account: createdRow });

    prisma.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '6.19.3',
      }),
    );
    expect(
      await repo.createGoogleAccountWithOutbox({
        accountId,
        username: 'Elena_Bastion',
        providerAccountId: 'sub-1',
        email: 'elena@covenant.dev',
        outboxEvent,
      }),
    ).toEqual({ status: 'conflict' });

    prisma.$transaction.mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(
      repo.createGoogleAccountWithOutbox({
        accountId,
        username: 'Elena_Bastion',
        providerAccountId: 'sub-1',
        email: 'elena@covenant.dev',
        outboxEvent,
      }),
    ).rejects.toThrow('DB connection lost');

    prisma.account.findUnique.mockResolvedValueOnce(null);
    await repo.findUnlinkCandidates(accountId);
    expect(prisma.account.findUnique).toHaveBeenCalledWith({
      where: { id: accountId },
      select: {
        passwordHash: true,
        passkeys: { select: { id: true }, take: 1 },
        oauthAccounts: {
          select: { id: true, provider: true },
          take: MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
        },
      },
    });
  });
});
