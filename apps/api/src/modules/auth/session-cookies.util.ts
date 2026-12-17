import type { Response } from 'express';
import type { SessionService } from './session.service';

// `secure: true` é literal de propósito: o gate MEL-16 (audit:secrets) cobra isso,
// e Chrome e Firefox aceitam cookie Secure em http://localhost (contexto seguro).

export const REFRESH_COOKIE_PATH = '/api/v1/auth';
const OAUTH_BIND_COOKIE_TTL_MS = 300_000;

export function writeAuthCookies(
  res: Response,
  sessionService: SessionService,
  sessionSid: string,
  refreshToken: string | null,
): void {
  const { sessionCookieName, refreshCookieName, sameSite, domain } =
    sessionService.getCookieNames();

  res.cookie(sessionCookieName, sessionSid, {
    httpOnly: true,
    sameSite,
    secure: true,
    path: '/',
    maxAge: sessionService.getSessionTtlSec() * 1000,
    ...(domain ? { domain } : {}),
  });

  if (refreshToken) {
    res.cookie(refreshCookieName, refreshToken, {
      httpOnly: true,
      sameSite,
      secure: true,
      path: REFRESH_COOKIE_PATH,
      maxAge: sessionService.getRefreshTtlDays() * 86_400_000,
      ...(domain ? { domain } : {}),
    });
  }
}

export function clearAuthCookies(
  res: Response,
  sessionService: SessionService,
): void {
  const { sessionCookieName, refreshCookieName, sameSite, domain } =
    sessionService.getCookieNames();

  res.clearCookie(sessionCookieName, {
    httpOnly: true,
    sameSite,
    secure: true,
    path: '/',
    ...(domain ? { domain } : {}),
  });
  res.clearCookie(refreshCookieName, {
    httpOnly: true,
    sameSite,
    secure: true,
    path: REFRESH_COOKIE_PATH,
    ...(domain ? { domain } : {}),
  });
}

export function writeOAuthBindCookie(
  res: Response,
  sessionService: SessionService,
  bindCookieValue: string,
): void {
  const { oauthBindCookieName, sameSite, domain } =
    sessionService.getCookieNames();
  const oauthSameSite = sameSite === 'strict' ? 'lax' : sameSite;

  res.cookie(oauthBindCookieName, bindCookieValue, {
    httpOnly: true,
    sameSite: oauthSameSite,
    secure: true,
    path: REFRESH_COOKIE_PATH,
    maxAge: OAUTH_BIND_COOKIE_TTL_MS,
    ...(domain ? { domain } : {}),
  });
}

export function clearOAuthBindCookie(
  res: Response,
  sessionService: SessionService,
): string {
  const { oauthBindCookieName, sameSite, domain } =
    sessionService.getCookieNames();
  const oauthSameSite = sameSite === 'strict' ? 'lax' : sameSite;

  res.clearCookie(oauthBindCookieName, {
    httpOnly: true,
    sameSite: oauthSameSite,
    secure: true,
    path: REFRESH_COOKIE_PATH,
    ...(domain ? { domain } : {}),
  });
  return oauthBindCookieName;
}
