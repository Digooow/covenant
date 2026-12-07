import type { Response } from 'express';
import {
  clearAuthCookies,
  clearOAuthBindCookie,
  REFRESH_COOKIE_PATH,
  writeAuthCookies,
  writeOAuthBindCookie,
} from './session-cookies.util';
import type { SessionService } from './session.service';

function createSessionServiceMock(): SessionService {
  return {
    getCookieNames: () => ({
      sessionCookieName: '__Host-covenant_session',
      refreshCookieName: '__Secure-covenant_refresh',
      oauthBindCookieName: '__Secure-covenant_oauth_bind',
      secure: false,
      sameSite: 'strict',
    }),
    getSessionTtlSec: () => 900,
    getRefreshTtlDays: () => 7,
  } as unknown as SessionService;
}

describe('session-cookies.util', () => {
  it('always writes auth and OAuth bind cookies with httpOnly and secure flags', () => {
    const cookieCalls: Array<
      readonly [string, string, Record<string, unknown>]
    > = [];
    const clearCalls: Array<readonly [string, Record<string, unknown>]> = [];
    const res = {
      cookie: jest.fn(
        (name: string, val: string, opts: Record<string, unknown>) => {
          cookieCalls.push([name, val, opts]);
        },
      ),
      clearCookie: jest.fn((name: string, opts: Record<string, unknown>) => {
        clearCalls.push([name, opts]);
      }),
    } as unknown as Response;
    const sessionService = createSessionServiceMock();

    writeAuthCookies(res, sessionService, 'sid-1', 'refresh-1');
    writeOAuthBindCookie(res, sessionService, 'bind-1');
    clearAuthCookies(res, sessionService);
    const clearedBindName = clearOAuthBindCookie(res, sessionService);

    expect(clearedBindName).toBe('__Secure-covenant_oauth_bind');
    expect(cookieCalls).toHaveLength(3);
    for (const [, , opts] of cookieCalls) {
      expect(opts['httpOnly']).toBe(true);
      expect(opts['secure']).toBe(true);
    }
    expect(cookieCalls[1]?.[2]['path']).toBe(REFRESH_COOKIE_PATH);
    expect(cookieCalls[2]?.[2]['sameSite']).toBe('lax');

    expect(clearCalls).toHaveLength(3);
    for (const [, opts] of clearCalls) {
      expect(opts['httpOnly']).toBe(true);
      expect(opts['secure']).toBe(true);
    }
  });
});
