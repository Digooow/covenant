import type { PrismaService } from '../../infra/prisma.service';
import {
  MAX_PASSKEYS_PER_ACCOUNT,
  PASSKEY_SUMMARY_SELECT,
} from './account.repository';
import { PasskeyRepository } from './passkey.repository';

describe('PasskeyRepository (Prisma isolation & explicit take limits)', () => {
  const accountId = '550e8400-e29b-41d4-a716-446655440000';
  const passkeyId = '550e8400-e29b-41d4-a716-446655440055';

  it('applies explicit take on listPasskeysByAccount, registration lookup, and login descriptors', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const findUnique = jest.fn().mockResolvedValue(null);
    const findFirst = jest.fn().mockResolvedValue({
      passkeys: [{ credentialId: 'cred-1', transports: ['internal'] }],
    });

    const prismaMock = {
      accountPasskey: { findMany },
      account: { findUnique, findFirst },
    } as unknown as PrismaService;

    const repository = new PasskeyRepository(prismaMock);

    await repository.listPasskeysByAccount(accountId);
    expect(findMany).toHaveBeenCalledWith({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      take: MAX_PASSKEYS_PER_ACCOUNT,
      select: PASSKEY_SUMMARY_SELECT,
    });

    await repository.findAccountForRegistration(accountId);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: accountId },
      select: {
        id: true,
        username: true,
        email: true,
        passkeys: {
          select: { credentialId: true, transports: true },
          take: MAX_PASSKEYS_PER_ACCOUNT,
        },
      },
    });

    const descriptors = await repository.findPasskeyDescriptorsForLogin({
      email: 'elena@example.com',
    });
    expect(descriptors).toEqual([
      { credentialId: 'cred-1', transports: ['internal'] },
    ]);
    expect(findFirst).toHaveBeenCalledWith({
      where: { email: 'elena@example.com' },
      select: {
        passkeys: {
          select: { credentialId: true, transports: true },
          take: MAX_PASSKEYS_PER_ACCOUNT,
        },
      },
    });
  });

  function createLockedTx(
    account: {
      readonly passwordHash: string | null;
      readonly passkeys: readonly { readonly id: string }[];
      readonly oauthAccounts: readonly { readonly provider: string }[];
    } | null,
  ) {
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue(account ? [{ id: accountId }] : []),
      account: { findUnique: jest.fn().mockResolvedValue(account) },
      accountPasskey: { delete: jest.fn().mockResolvedValue({}) },
    };
    const prismaMock = {
      $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    } as unknown as PrismaService;
    return { tx, repository: new PasskeyRepository(prismaMock) };
  }

  it('locks the account and deletes a passkey only when another login method stays', async () => {
    const withPassword = createLockedTx({
      passwordHash: 'hash',
      passkeys: [{ id: passkeyId }],
      oauthAccounts: [],
    });
    expect(
      await withPassword.repository.deletePasskeyForAccount(
        accountId,
        passkeyId,
      ),
    ).toBe('deleted');
    expect(withPassword.tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(withPassword.tx.accountPasskey.delete).toHaveBeenCalledWith({
      where: { id: passkeyId },
    });

    const withGoogle = createLockedTx({
      passwordHash: null,
      passkeys: [{ id: passkeyId }],
      oauthAccounts: [{ provider: 'google' }],
    });
    expect(
      await withGoogle.repository.deletePasskeyForAccount(accountId, passkeyId),
    ).toBe('deleted');
  });

  it('refuses to delete the last login method and reports absent passkeys', async () => {
    const lastOne = createLockedTx({
      passwordHash: null,
      passkeys: [{ id: passkeyId }],
      oauthAccounts: [],
    });
    expect(
      await lastOne.repository.deletePasskeyForAccount(accountId, passkeyId),
    ).toBe('last_login_method');
    expect(lastOne.tx.accountPasskey.delete).not.toHaveBeenCalled();

    const otherPasskey = createLockedTx({
      passwordHash: null,
      passkeys: [{ id: 'other-passkey' }],
      oauthAccounts: [],
    });
    expect(
      await otherPasskey.repository.deletePasskeyForAccount(
        accountId,
        passkeyId,
      ),
    ).toBe('not_found');

    const noAccount = createLockedTx(null);
    expect(
      await noAccount.repository.deletePasskeyForAccount(accountId, passkeyId),
    ).toBe('not_found');
    expect(noAccount.tx.account.findUnique).not.toHaveBeenCalled();
  });
});
