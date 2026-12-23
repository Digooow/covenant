import {
  type ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { SessionService } from '../../modules/auth/session.service';
import { ALLOW_MFA_PENDING_KEY } from '../decorators/allow-mfa-pending.decorator';
import type { RequestWithAccount } from '../decorators/current-account.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { StructuredLoggerService } from '../telemetry/structured-logger.service';
import { CsrfOriginGuard } from './csrf-origin.guard';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { readSessionCookie } from '../http/session-cookie.util';
import { SessionAuthGuard } from './session-auth.guard';
import { AccountThrottlerGuard } from './account-throttler.guard';

function createHttpContext(req: unknown): ExecutionContext {
  const handler = () => undefined;
  class DummyController {}
  return {
    getHandler: () => handler,
    getClass: () => DummyController,
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('HTTP Security Guards (SessionAuthGuard, CsrfOriginGuard, AccountThrottlerGuard)', () => {
  it('enforces @Public, cookie session, MFA_PENDING gate, and account projection in SessionAuthGuard', async () => {
    expect(
      readSessionCookie(
        { cookies: null } as unknown as RequestWithAccount,
        's',
      ),
    ).toBeUndefined();
    expect(
      readSessionCookie(
        { cookies: { s: 'abc' } } as unknown as RequestWithAccount,
        's',
      ),
    ).toBe('abc');

    let isPublic = true;
    let allowMfaPending = false;
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => {
        if (key === IS_PUBLIC_KEY) {
          return isPublic;
        }
        if (key === ALLOW_MFA_PENDING_KEY) {
          return allowMfaPending;
        }
        return false;
      }),
    } as unknown as Reflector;

    const getSessionByRawSid = jest.fn();
    const sessionService = {
      getCookieNames: () => ({ sessionCookieName: 'covenant_session' }),
      getSessionByRawSid,
    } as unknown as SessionService;

    const guard = new SessionAuthGuard(reflector, sessionService);
    const req: RequestWithAccount = {
      cookies: { covenant_session: 'raw-sid' },
    } as unknown as RequestWithAccount;

    expect(await guard.canActivate(createHttpContext(req))).toBe(true);
    expect(getSessionByRawSid).not.toHaveBeenCalled();

    isPublic = false;
    getSessionByRawSid.mockResolvedValueOnce(null);
    await expect(guard.canActivate(createHttpContext(req))).rejects.toThrow(
      UnauthorizedException,
    );

    getSessionByRawSid.mockResolvedValueOnce({
      accountId: 'acc-1',
      username: 'Elena',
      familyId: 'fam-1',
      sidHash: 'hash-1',
      state: 'MFA_PENDING',
    });
    await expect(guard.canActivate(createHttpContext(req))).rejects.toThrow(
      ForbiddenException,
    );

    allowMfaPending = true;
    getSessionByRawSid.mockResolvedValueOnce({
      accountId: 'acc-1',
      username: 'Elena',
      familyId: 'fam-1',
      sidHash: 'hash-1',
      state: 'MFA_PENDING',
    });
    expect(await guard.canActivate(createHttpContext(req))).toBe(true);
    expect(req.account).toEqual({
      accountId: 'acc-1',
      username: 'Elena',
      role: 'PLAYER',
      sessionState: 'MFA_PENDING',
      familyId: 'fam-1',
      sidHash: 'hash-1',
    });
  });

  it('blocks unsafe content types, cross-site fetch metadata, bad origins/referers, and cookie mutations without origin', () => {
    const config = {
      get: jest.fn(() => 'http://localhost:4200, https://covenant.pages.dev/'),
    } as unknown as ConfigService<ApiEnvConfig, true>;
    const guard = new CsrfOriginGuard(config, new StructuredLoggerService());

    const makeReq = (params: {
      method: string;
      headers?: Record<string, string>;
      cookies?: Record<string, string>;
    }) => {
      const headers = params.headers ?? {};
      return {
        method: params.method,
        path: '/api/v1/characters',
        url: '/api/v1/characters',
        cookies: params.cookies ?? {},
        header: (name: string) => headers[name.toLowerCase()],
      } as unknown as Request;
    };

    expect(
      guard.canActivate(createHttpContext(makeReq({ method: 'GET' }))),
    ).toBe(true);
    expect(
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: 'https://covenant.pages.dev',
            },
          }),
        ),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'POST',
            headers: {
              referer: 'http://localhost:4200/personagem?tab=forja',
            },
          }),
        ),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'POST',
            headers: { 'content-type': 'multipart/form-data; boundary=123' },
          }),
        ),
      ),
    ).toThrow(ForbiddenException);

    expect(
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'POST',
            headers: {
              'sec-fetch-site': 'cross-site',
              origin: 'https://covenant.pages.dev',
            },
          }),
        ),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'PUT',
            headers: { 'sec-fetch-site': 'cross-site' },
          }),
        ),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'DELETE',
            headers: { referer: 'not-a-valid-url' },
          }),
        ),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        createHttpContext(
          makeReq({
            method: 'POST',
            cookies: { covenant_session: 'sid-1' },
          }),
        ),
      ),
    ).toThrow(ForbiddenException);
  });

  it('tracks rate-limit keys by accountId for authenticated requests and by IP for visitors', async () => {
    const throttler = Object.create(
      AccountThrottlerGuard.prototype,
    ) as AccountThrottlerGuard & {
      getTracker(req: Record<string, unknown>): Promise<string>;
    };

    expect(
      await throttler.getTracker({
        account: { accountId: 'account-42' },
        ip: '10.0.0.1',
      }),
    ).toBe('account:account-42');
    expect(await throttler.getTracker({ ip: '192.168.1.5' })).toBe(
      'ip:192.168.1.5',
    );
    expect(await throttler.getTracker({ ip: '' })).toBe('ip:unknown');
  });

  it('enforces bounded in-memory rate limit fallback when Redis throws', async () => {
    const logger = new StructuredLoggerService();
    jest.spyOn(logger, 'emitEvent').mockImplementation(() => undefined);
    const storage = new RedisThrottlerStorage(
      {
        incrementThrottle: jest.fn().mockRejectedValue(new Error('Redis down')),
      } as never,
      logger,
    );

    const first = await storage.increment(
      'ip:1.2.3.4',
      60_000,
      2,
      30_000,
      'default',
    );
    const second = await storage.increment(
      'ip:1.2.3.4',
      60_000,
      2,
      30_000,
      'default',
    );
    const third = await storage.increment(
      'ip:1.2.3.4',
      60_000,
      2,
      30_000,
      'default',
    );
    expect(first.isBlocked).toBe(false);
    expect(second.isBlocked).toBe(false);
    expect(third.isBlocked).toBe(true);
    expect(third.timeToBlockExpire).toBeGreaterThan(0);
  });
});
