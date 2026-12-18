export const REFRESH_GRACE_TTL_SEC = 10;
/** Esperas entre leituras da chave de graça (~600 ms no total) quando o Redis é remoto. */
export const REFRESH_GRACE_POLL_DELAYS_MS: readonly number[] = [
  40, 80, 160, 320,
];
const MIN_REFRESH_TOKEN_LENGTH = 20;

export interface RefreshGraceEnvelope {
  readonly accountId: string;
  readonly familyId: string;
  readonly sessionSid: string;
  readonly refreshToken: string;
}

export function refreshGraceKey(tokenHash: string): string {
  return `refresh_grace:${tokenHash}`;
}

export function looksLikeRefreshToken(raw: string | undefined): boolean {
  return Boolean(raw && raw.length >= MIN_REFRESH_TOKEN_LENGTH);
}

export function isGraceEnvelopeForFamily(
  grace: RefreshGraceEnvelope,
  accountId: string,
  familyId: string,
): boolean {
  return (
    grace.accountId === accountId &&
    grace.familyId === familyId &&
    Boolean(grace.sessionSid) &&
    Boolean(grace.refreshToken)
  );
}

export function isGraceSessionForFamily(
  session: { readonly accountId: string; readonly familyId: string } | null,
  accountId: string,
  familyId: string,
): boolean {
  return session?.accountId === accountId && session.familyId === familyId;
}

/**
 * A rotação grava no banco antes de criar a sessão e a chave de grace no
 * Redis. Com Redis remoto isso passa fácil de 40 ms, e a segunda aba caía em
 * "reuso detectado", revogando a família inteira. Espera até ~600 ms.
 */
export async function pollRefreshGrace<T>(
  resolveGrace: () => Promise<T | null>,
  delaysMs: readonly number[] = REFRESH_GRACE_POLL_DELAYS_MS,
): Promise<T | null> {
  const [delayMs, ...rest] = delaysMs;
  if (delayMs === undefined) {
    return null;
  }
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  const grace = await resolveGrace();
  return grace ?? pollRefreshGrace(resolveGrace, rest);
}
