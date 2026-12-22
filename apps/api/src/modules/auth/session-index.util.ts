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

/**
 * Apaga a sessão e tira o sid do índice da conta. Sem o SREM o índice só
 * crescia e cada refresh/logout lia todos os sids antigos.
 */
export async function deleteIndexedSession<
  TSession extends { readonly accountId: string },
>(
  redis: Pick<SessionRepository, 'getJson' | 'delKeys' | 'removeSetMembers'>,
  sidHash: string,
): Promise<TSession | null> {
  const key = sessionKey(sidHash);
  const session = await redis.getJson<TSession>(key);
  await redis.delKeys(key);
  if (session) {
    await redis.removeSetMembers(
      accountSessionsKey(session.accountId),
      sidHash,
    );
  }
  return session;
}

/**
 * Lê todas as sessões indexadas da conta; as já expiradas vêm com `null` e
 * saem do índice num único SREM, para o conjunto não crescer sem limite.
 */
export async function loadAccountSessions<TSession>(
  redis: Pick<
    SessionRepository,
    'getSetMembers' | 'getJson' | 'removeSetMembers'
  >,
  accountId: string,
): Promise<readonly IndexedSession<TSession>[]> {
  const indexKey = accountSessionsKey(accountId);
  const sidHashes = await redis.getSetMembers(indexKey);
  const entries = await Promise.all(
    sidHashes.map(async (sidHash) => ({
      sidHash,
      session: await redis.getJson<TSession>(sessionKey(sidHash)),
    })),
  );
  const staleSidHashes = entries
    .filter((entry) => entry.session === null)
    .map((entry) => entry.sidHash);
  if (staleSidHashes.length > 0) {
    await redis.removeSetMembers(indexKey, ...staleSidHashes);
  }
  return entries;
}

/**
 * Quando a família de sessões começou com um login de verdade. O refresh cria
 * uma sessão nova (com `createdAt` novo) na mesma família, então só esta chave
 * diz há quanto tempo a pessoa provou ser a dona da conta.
 */
export function familyAuthKey(familyId: string): string {
  return `family_auth:${familyId}`;
}

interface FamilyAuthRecord {
  readonly authenticatedAt: string;
}

export async function recordFamilyAuthentication(
  redis: Pick<SessionRepository, 'setJsonEx'>,
  familyId: string,
  authenticatedAt: string,
  ttlSeconds: number,
): Promise<void> {
  await redis.setJsonEx(familyAuthKey(familyId), ttlSeconds, {
    authenticatedAt,
  } satisfies FamilyAuthRecord);
}

export async function readFamilyAuthentication(
  redis: Pick<SessionRepository, 'getJson'>,
  familyId: string,
): Promise<string | null> {
  const record = await redis.getJson<FamilyAuthRecord>(familyAuthKey(familyId));
  return record?.authenticatedAt ?? null;
}
