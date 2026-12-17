import { SAFE_INTERNAL_ROUTE_PATTERN } from '@covenant/shared';

const PUBLIC_OAUTH_RETURN_PATHS = new Set(['/', '/inicio', '/personagem']);

export function sanitizeOAuthReturnPath(returnTo?: string): string {
  const trimmed = returnTo?.trim() ?? '';
  if (!trimmed || !SAFE_INTERNAL_ROUTE_PATTERN.test(trimmed)) {
    return '/';
  }
  return trimmed;
}

export function resolvePublicOAuthReturnPath(returnPath: string): string {
  return PUBLIC_OAUTH_RETURN_PATHS.has(returnPath) ? returnPath : '/';
}

function trimTrailingSlash(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }
  return value.slice(0, end);
}

export function buildGoogleRedirectUrl(
  baseRedirect: string,
  returnPath: string,
  query?: Readonly<Record<string, string>>,
): string {
  const normalizedBase = trimTrailingSlash(baseRedirect);
  const safePath = sanitizeOAuthReturnPath(returnPath);
  const search = query ? new URLSearchParams(query).toString() : '';
  return search
    ? `${normalizedBase}${safePath}?${search}`
    : `${normalizedBase}${safePath}`;
}
