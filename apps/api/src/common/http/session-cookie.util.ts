import type { Request } from 'express';

/** Lê um cookie string não vazio do request (cookie-parser), sem confiar no tipo. */
export function readSessionCookie(
  req: Request,
  cookieName: string,
): string | undefined {
  const cookies: unknown = req.cookies;
  if (typeof cookies !== 'object' || cookies === null) {
    return undefined;
  }
  const value = (cookies as Record<string, unknown>)[cookieName];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
