import type { SessionRepository } from './auth-storage.ports';

export interface IndexedSession<TSession> {
  readonly sidHash: string;
  readonly session: TSession | null;
}

export function sessionKey(sidHash: string): string {
  return `sess:${sidHash}`;
}

export function accountSessionsKey(accountId: string): string {
  return `account_sessions:${accountId}`;
}

/** Lê todas as sessões indexadas da conta; as já expiradas vêm com `null`. */
export async function loadAccountSessions<TSession>(
  redis: Pick<SessionRepository, 'getSetMembers' | 'getJson'>,
  accountId: string,
): Promise<readonly IndexedSession<TSession>[]> {
  const sidHashes = await redis.getSetMembers(accountSessionsKey(accountId));
  return Promise.all(
    sidHashes.map(async (sidHash) => ({
      sidHash,
      session: await redis.getJson<TSession>(sessionKey(sidHash)),
    })),
  );
}
