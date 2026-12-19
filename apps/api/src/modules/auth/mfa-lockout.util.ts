import { HttpException, HttpStatus } from '@nestjs/common';
import type { RedisService } from '../../infra/redis.service';
import { mfaFailKey } from './account-redis-keys';

export const MFA_MAX_FAILURES = 5;
export const MFA_LOCK_WINDOW_SEC = 300;

export type MfaLockoutStore = Pick<
  RedisService,
  'getString' | 'setStringEx' | 'incrementCounterWithTtl'
>;

export interface MfaLockoutTicket {
  readonly failKey: string;
  readonly failCount: number;
}

export async function assertMfaNotLocked(
  store: MfaLockoutStore,
  accountId: string,
): Promise<MfaLockoutTicket> {
  const failKey = mfaFailKey(accountId);
  const failCount = Number((await store.getString(failKey)) ?? '0');
  if (failCount >= MFA_MAX_FAILURES) {
    throw new HttpException(
      'Muitas tentativas de 2FA falharam. Aguarde 5 minutos antes de tentar novamente.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return { failKey, failCount };
}

export async function recordMfaFailure(
  store: MfaLockoutStore,
  ticket: MfaLockoutTicket,
): Promise<void> {
  if (typeof store.incrementCounterWithTtl === 'function') {
    await store.incrementCounterWithTtl(ticket.failKey, MFA_LOCK_WINDOW_SEC);
    return;
  }
  await store.setStringEx(
    ticket.failKey,
    MFA_LOCK_WINDOW_SEC,
    String(ticket.failCount + 1),
  );
}
