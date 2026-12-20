import { HttpException, HttpStatus } from '@nestjs/common';
import type { RedisService } from '../../infra/redis.service';
import { mfaFailKey } from './account-redis-keys';

export const MFA_MAX_FAILURES = 5;
export const MFA_LOCK_WINDOW_SEC = 300;

export type MfaLockoutStore = Pick<RedisService, 'incrementCounterWithTtl'>;

export async function reserveMfaAttempt(
  store: MfaLockoutStore,
  accountId: string,
): Promise<string> {
  const failKey = mfaFailKey(accountId);
  const attempt = await store.incrementCounterWithTtl(
    failKey,
    MFA_LOCK_WINDOW_SEC,
  );
  if (attempt > MFA_MAX_FAILURES) {
    throw new HttpException(
      'Muitas tentativas de 2FA falharam. Aguarde 5 minutos antes de tentar novamente.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return failKey;
}
