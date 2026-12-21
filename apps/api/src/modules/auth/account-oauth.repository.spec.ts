import { OutboxStatus, Prisma } from '@prisma/client';
import { createDeepPrismaMock } from '../../testing/prisma-mock.helper';
import { AccountOAuthRepository } from './account-oauth.repository';
import {
  MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
  MAX_PASSKEYS_PER_ACCOUNT,
} from './account.repository';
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
  });

  it('creates Google account with OutboxEvent and maps P2002 to conflict', async () => {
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
        meta: { target: ['username'] },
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
    ).toEqual({ status: 'username_conflict' });

    prisma.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { target: ['email'] },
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
    ).toEqual({ status: 'account_conflict' });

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
  });

  it('locks the account and unlinks Google only when another login method stays', async () => {
    const prisma = createDeepPrismaMock();
    prisma.$transaction.mockImplementation((fn) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)(prisma),
    );
    prisma.$queryRaw.mockResolvedValue([{ id: accountId }] as never);
    prisma.accountOAuthAccount.deleteMany.mockResolvedValue({ count: 1 });
    const repo = new AccountOAuthRepository(prisma);
    const methods = (
      passwordHash: string | null,
      passkeys: number,
      providers: readonly string[],
    ) =>
      ({
        passwordHash,
        passkeys: Array.from({ length: passkeys }, (_, i) => ({
          id: `pk-${i}`,
        })),
        oauthAccounts: providers.map((provider) => ({ provider })),
      }) as never;

    prisma.account.findUnique.mockResolvedValueOnce(
      methods(null, 0, ['google']),
    );
    expect(await repo.unlinkGoogleIfOtherAuth(accountId)).toBe('no_other_auth');
    expect(prisma.accountOAuthAccount.deleteMany).not.toHaveBeenCalled();
    expect(prisma.account.findUnique).toHaveBeenLastCalledWith({
      where: { id: accountId },
      select: {
        passwordHash: true,
        passkeys: { select: { id: true }, take: MAX_PASSKEYS_PER_ACCOUNT },
        oauthAccounts: {
          select: { provider: true },
          take: MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
        },
      },
    });

    prisma.account.findUnique.mockResolvedValueOnce(
      methods(null, 1, ['google']),
    );
    expect(await repo.unlinkGoogleIfOtherAuth(accountId)).toBe('unlinked');
    expect(prisma.accountOAuthAccount.deleteMany).toHaveBeenCalledWith({
      where: { accountId, provider: 'google' },
    });

    prisma.$queryRaw.mockResolvedValueOnce([] as never);
    expect(await repo.unlinkGoogleIfOtherAuth(accountId)).toBe('not_found');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
  });
});
