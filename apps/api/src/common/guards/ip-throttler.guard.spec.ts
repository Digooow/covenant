import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { AccountThrottlerGuard } from './account-throttler.guard';
import { CsrfOriginGuard } from './csrf-origin.guard';
import { GLOBAL_GUARD_CHAIN } from './global-guard-chain';
import {
  IP_THROTTLE_LIMIT_MULTIPLIER,
  IpThrottlerGuard,
  resolveClientIp,
} from './ip-throttler.guard';
import { RbacGuard } from './rbac.guard';
import { SessionAuthGuard } from './session-auth.guard';

const ROUTE_LIMIT = 3;

interface ThrottlerHit {
  readonly totalHits: number;
  readonly timeToExpire: number;
  readonly isBlocked: boolean;
  readonly timeToBlockExpire: number;
}

function contextFor(ip: string): ExecutionContext {
  class ThrottledController {}
  const handler = () => undefined;
  return {
    getHandler: () => handler,
    getClass: () => ThrottledController,
    switchToHttp: () => ({
      getRequest: () => ({ ip, headers: {} }),
      getResponse: () => ({ header: jest.fn() }),
    }),
  } as unknown as ExecutionContext;
}

describe('IpThrottlerGuard (teto por IP antes da autenticação)', () => {
  it('tracks every request by client IP, even when an account is attached', async () => {
    const guard = Object.create(IpThrottlerGuard.prototype) as {
      getTracker(req: Record<string, unknown>): Promise<string>;
    };

    expect(
      await guard.getTracker({ ip: '10.0.0.7', account: { accountId: 'a' } }),
    ).toBe('edge-ip:10.0.0.7');
    expect(await guard.getTracker({ ip: '' })).toBe('edge-ip:unknown');
    expect(resolveClientIp({ ip: 42 })).toBe('unknown');
  });

  it('applies the route limit times the IP multiplier and blocks past it', async () => {
    let hits = 0;
    const increment = jest.fn(
      (_key: string, ttl: number, limit: number): Promise<ThrottlerHit> => {
        hits += 1;
        const isBlocked = hits > limit;
        return Promise.resolve({
          totalHits: hits,
          timeToExpire: ttl / 1000,
          isBlocked,
          timeToBlockExpire: isBlocked ? 60 : 0,
        });
      },
    );
    const storage = { increment } as unknown as ThrottlerStorage;
    const guard = new IpThrottlerGuard(
      { throttlers: [{ ttl: 60_000, limit: ROUTE_LIMIT }] },
      storage,
      new Reflector(),
    );
    const ctx = contextFor('203.0.113.9');
    const allowed = ROUTE_LIMIT * IP_THROTTLE_LIMIT_MULTIPLIER;

    for (let hit = 0; hit < allowed; hit += 1) {
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
    }
    await expect(guard.canActivate(ctx)).rejects.toThrow();
    expect(increment.mock.calls[0]?.[2]).toBe(allowed);
  });

  it('is registered after CSRF and before session, RBAC and account guards', () => {
    expect([...GLOBAL_GUARD_CHAIN]).toEqual([
      CsrfOriginGuard,
      IpThrottlerGuard,
      SessionAuthGuard,
      RbacGuard,
      AccountThrottlerGuard,
    ]);
  });
});
