import type { Prisma } from '@prisma/client';
import {
  MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
  MAX_PASSKEYS_PER_ACCOUNT,
} from './account-record.types';

export interface AccountLoginMethods {
  readonly hasPassword: boolean;
  readonly passkeyIds: readonly string[];
  readonly oauthProviders: readonly string[];
}

/**
 * Trava a linha da conta e lê os métodos de login dela dentro da transação.
 * Sem a trava, remover a última passkey e desvincular o Google ao mesmo tempo
 * passavam cada um na sua checagem e a conta ficava sem nenhum jeito de entrar.
 */
export async function lockAccountLoginMethods(
  tx: Prisma.TransactionClient,
  accountId: string,
): Promise<AccountLoginMethods | null> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Account" WHERE id = ${accountId}::uuid FOR UPDATE`;
  if (locked.length === 0) return null;

  const account = await tx.account.findUnique({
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
  if (!account) return null;

  return {
    hasPassword: account.passwordHash !== null,
    passkeyIds: account.passkeys.map((passkey) => passkey.id),
    oauthProviders: account.oauthAccounts.map((oauth) => oauth.provider),
  };
}
