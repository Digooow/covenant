export const REFRESH_GRACE_TTL_SEC = 10;
export const REFRESH_GRACE_RETRY_DELAY_MS = 40;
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

export function waitRefreshGraceRetry(): Promise<void> {
  return new Promise((resolve) =>
    setTimeout(resolve, REFRESH_GRACE_RETRY_DELAY_MS),
  );
}
