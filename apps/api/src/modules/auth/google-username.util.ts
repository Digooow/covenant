import type { VerifiedGoogleClaims } from './google-oidc.verifier';

export const GOOGLE_USERNAME_FALLBACK_PREFIX = 'Wanderer';

function trimEdgeDelimiters(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && (value[start] === '_' || value[start] === '-')) {
    start += 1;
  }
  while (end > start && (value[end - 1] === '_' || value[end - 1] === '-')) {
    end -= 1;
  }
  return value.slice(start, end);
}

function normalizeGoogleUsernameSegment(raw: string): string {
  const ascii = raw
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .replaceAll(/[^a-zA-Z0-9_-]/g, '_')
    .replaceAll(/_+/g, '_');
  return trimEdgeDelimiters(ascii).slice(0, 18);
}

function isUsableUsernamePrefix(candidate: string): boolean {
  return (
    candidate.length >= 3 && (candidate.match(/[a-zA-Z0-9]/g)?.length ?? 0) >= 2
  );
}

export function pickGoogleUsernamePrefix(
  claims: Pick<VerifiedGoogleClaims, 'name' | 'email'>,
): string {
  const fromName = claims.name
    ? normalizeGoogleUsernameSegment(claims.name)
    : '';
  if (isUsableUsernamePrefix(fromName)) {
    return fromName;
  }
  const fromEmail = normalizeGoogleUsernameSegment(
    claims.email.split('@')[0] ?? '',
  );
  return isUsableUsernamePrefix(fromEmail)
    ? fromEmail
    : GOOGLE_USERNAME_FALLBACK_PREFIX;
}
