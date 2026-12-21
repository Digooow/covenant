import { CHARACTER_MAX_PER_ACCOUNT } from '@covenant/shared';
import { OutboxStatus, Prisma } from '@prisma/client';
import type { PrismaService } from '../../infra/prisma.service';
import {
  AccountRepository,
  MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
  MAX_PASSKEYS_PER_ACCOUNT,
} from './account.repository';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';

describe('AccountRepository (Prisma isolation, P2002/P2025, OutboxStatus & take limits)', () => {
  const accountId = '550e8400-e29b-41d4-a716-446655440000';
  const worldOutboxEvent: AuthOutboxCreateInput = {
    id: '550e8400-e29b-41d4-a716-446655440010',
    aggregateType: 'Account',
    aggregateId: accountId,
    eventType: 'covenant.world.events.v1',
    payload: { eventId: '550e8400-e29b-41d4-a716-446655440010' },
    status: OutboxStatus.PENDING,
  };
  const emailOutboxEvent: AuthOutboxCreateInput = {
    id: '550e8400-e29b-41d4-a716-446655440011',
    aggregateType: 'EmailNotification',
    aggregateId: accountId,
    eventType: 'covenant.notifications.email.v1',
    payload: { version: 1, ciphertext: 'enc' },
    status: OutboxStatus.PENDING,
  };

  it('registers account with refresh token and OutboxStatus.PENDING events, returning conflict on P2002', async () => {
    const now = new Date('2026-11-22T10:00:00.000Z');
    const createdAccount = {
      id: accountId,
      username: 'Elena_Bastion',
      email: 'elena@example.com',
      emailVerifiedAt: null,
      mfaEnabled: false,
      passwordHash: 'argon2-hash',
      lastMapId: 'covenant-haven',
      lastX: 400,
      lastY: 320,
      createdAt: now,
    };

    const accountCreate = jest.fn().mockResolvedValue(createdAccount);
    const refreshCreate = jest.fn().mockResolvedValue({ id: 'rt-1' });
    const outboxCreate = jest.fn().mockResolvedValue({ id: 'ev-1' });

    const prismaSuccess = {
      $transaction: jest.fn(
        (
          fn: (tx: {
            account: { create: typeof accountCreate };
            refreshToken: { create: typeof refreshCreate };
            outboxEvent: { create: typeof outboxCreate };
          }) => Promise<typeof createdAccount>,
        ) =>
          fn({
            account: { create: accountCreate },
            refreshToken: { create: refreshCreate },
            outboxEvent: { create: outboxCreate },
          }),
      ),
    } as unknown as PrismaService;

    const repoSuccess = new AccountRepository(prismaSuccess);
    const res = await repoSuccess.registerAccountWithSessionAndOutbox({
      accountId,
      username: 'Elena_Bastion',
      email: 'elena@example.com',
      passwordHash: 'argon2-hash',
      refreshToken: {
        tokenHash: 'hash-1',
        familyId: 'fam-1',
        expiresAt: new Date(now.getTime() + 86_400_000),
      },
      worldOutboxEvent,
      emailOutboxEvent,
    });

    expect(res).toEqual({ status: 'created', account: createdAccount });
    expect(outboxCreate).toHaveBeenCalledTimes(2);
    expect(outboxCreate).toHaveBeenNthCalledWith(1, { data: worldOutboxEvent });
    expect(outboxCreate).toHaveBeenNthCalledWith(2, { data: emailOutboxEvent });

    const prismaConflict = {
      $transaction: jest.fn(() =>
        Promise.reject(
          new Prisma.PrismaClientKnownRequestError('Unique violation', {
            code: 'P2002',
            clientVersion: '6.19.3',
          }),
        ),
      ),
    } as unknown as PrismaService;

    const repoConflict = new AccountRepository(prismaConflict);
    const conflictRes = await repoConflict.registerAccountWithSessionAndOutbox({
      accountId,
      username: 'Elena_Bastion',
      email: 'elena@example.com',
      passwordHash: 'argon2-hash',
      refreshToken: {
        tokenHash: 'hash-1',
        familyId: 'fam-1',
        expiresAt: new Date(now.getTime() + 86_400_000),
      },
      worldOutboxEvent,
      emailOutboxEvent,
    });
    expect(conflictRes).toEqual({ status: 'conflict' });
  });

  it('applies explicit take limits on security overview and GDPR export queries', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const prismaMock = {
      account: { findUnique },
    } as unknown as PrismaService;

    const repository = new AccountRepository(prismaMock);

    await repository.findSecurityOverviewById(accountId);
    expect(findUnique).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: accountId },
        select: expect.objectContaining({
          oauthAccounts: expect.objectContaining({ take: 1 }) as unknown,
          passkeys: expect.objectContaining({
            take: MAX_PASSKEYS_PER_ACCOUNT,
          }) as unknown,
        }) as unknown,
      }),
    );

    await repository.findExportSnapshotById(accountId);
    expect(findUnique).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: accountId },
        select: expect.objectContaining({
          oauthAccounts: expect.objectContaining({
            take: MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
          }) as unknown,
          passkeys: expect.objectContaining({
            take: MAX_PASSKEYS_PER_ACCOUNT,
          }) as unknown,
          characters: expect.objectContaining({
            take: CHARACTER_MAX_PER_ACCOUNT,
          }) as unknown,
        }) as unknown,
      }),
    );
  });

  it('deletes only unpublished books before deleting the account (preserving PUBLISHED books via SET NULL)', async () => {
    const order: string[] = [];
    const bookDeleteMany = jest.fn(() => {
      order.push('deleteUnpublishedBooks');
      return Promise.resolve({ count: 2 });
    });
    const del = jest
      .fn()
      .mockImplementationOnce(() => {
        order.push('deleteAccount');
        return Promise.resolve({ id: accountId });
      })
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: '6.19.3',
        }),
      );
    const prismaMock = {
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          book: { deleteMany: bookDeleteMany },
          account: { delete: del },
        }),
      ),
    } as unknown as PrismaService;

    const repository = new AccountRepository(prismaMock);
    expect(await repository.deleteAccountById(accountId)).toBe(true);
    expect(order).toEqual(['deleteUnpublishedBooks', 'deleteAccount']);
    expect(bookDeleteMany).toHaveBeenCalledWith({
      where: { authorAccountId: accountId, status: { not: 'PUBLISHED' } },
    });
    expect(await repository.deleteAccountById(accountId)).toBe(false);
  });
});
