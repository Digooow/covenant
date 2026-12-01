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

  it('returns boolean outcome for deletePasskeyForAccount', async () => {
    const deleteMany = jest
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const prismaMock = {
      accountPasskey: { deleteMany },
    } as unknown as PrismaService;

    const repository = new PasskeyRepository(prismaMock);
    expect(await repository.deletePasskeyForAccount(accountId, passkeyId)).toBe(
      true,
    );
    expect(await repository.deletePasskeyForAccount(accountId, passkeyId)).toBe(
      false,
    );
  });
});
