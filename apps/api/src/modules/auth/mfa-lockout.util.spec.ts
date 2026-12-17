import { HttpException, HttpStatus } from '@nestjs/common';
import {
  MFA_LOCK_WINDOW_SEC,
  MFA_MAX_FAILURES,
  type MfaLockoutStore,
  assertMfaNotLocked,
  recordMfaFailure,
} from './mfa-lockout.util';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

function createStore(failCount: string | null): jest.Mocked<MfaLockoutStore> {
  return {
    getString: jest.fn().mockResolvedValue(failCount),
    setStringEx: jest.fn().mockResolvedValue(undefined),
    incrementCounterWithTtl: jest.fn().mockResolvedValue(1),
  };
}

describe('mfa-lockout.util', () => {
  it('returns the failure ticket while under the limit', async () => {
    const store = createStore('2');

    await expect(assertMfaNotLocked(store, ACCOUNT_ID)).resolves.toEqual({
      failKey: `mfa_fail:${ACCOUNT_ID}`,
      failCount: 2,
    });
  });

  it('blocks with 429 once the failure limit is reached', async () => {
    const store = createStore(String(MFA_MAX_FAILURES));

    const attempt = assertMfaNotLocked(store, ACCOUNT_ID);

    await expect(attempt).rejects.toBeInstanceOf(HttpException);
    await expect(attempt).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
  });

  it('records failures with the atomic counter and its lock window', async () => {
    const store = createStore(null);
    const ticket = await assertMfaNotLocked(store, ACCOUNT_ID);

    await recordMfaFailure(store, ticket);

    expect(store.incrementCounterWithTtl).toHaveBeenCalledWith(
      `mfa_fail:${ACCOUNT_ID}`,
      MFA_LOCK_WINDOW_SEC,
    );
    expect(store.setStringEx).not.toHaveBeenCalled();
  });
});
