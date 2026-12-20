import { HttpException, HttpStatus } from '@nestjs/common';
import {
  MFA_LOCK_WINDOW_SEC,
  MFA_MAX_FAILURES,
  type MfaLockoutStore,
  reserveMfaAttempt,
} from './mfa-lockout.util';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

function createAtomicStore(): jest.Mocked<MfaLockoutStore> {
  const counters = new Map<string, number>();
  return {
    incrementCounterWithTtl: jest.fn<Promise<number>, [string, number]>(
      (key: string) => {
        const next = (counters.get(key) ?? 0) + 1;
        counters.set(key, next);
        return Promise.resolve(next);
      },
    ),
  };
}

describe('mfa-lockout.util', () => {
  it('atomically reserves attempts and blocks concurrent bursts past the limit', async () => {
    const store = createAtomicStore();
    const outcomes = await Promise.allSettled(
      Array.from({ length: MFA_MAX_FAILURES + 3 }, () =>
        reserveMfaAttempt(store, ACCOUNT_ID),
      ),
    );

    const allowed = outcomes.filter((r) => r.status === 'fulfilled');
    const blocked = outcomes.filter((r) => r.status === 'rejected');
    expect(allowed).toHaveLength(MFA_MAX_FAILURES);
    expect(blocked).toHaveLength(3);
    expect(allowed[0]).toMatchObject({ value: `mfa_fail:${ACCOUNT_ID}` });
    for (const rejection of blocked) {
      expect(rejection.reason).toBeInstanceOf(HttpException);
      expect(rejection.reason).toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
    }
    expect(store.incrementCounterWithTtl).toHaveBeenCalledWith(
      `mfa_fail:${ACCOUNT_ID}`,
      MFA_LOCK_WINDOW_SEC,
    );
  });
});
