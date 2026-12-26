import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { resolveClientIp } from './ip-throttler.guard';

function readAccountId(req: Record<string, unknown>): string | null {
  const account = req['account'];
  if (typeof account !== 'object' || account === null) {
    return null;
  }
  const accountId: unknown = Reflect.get(account, 'accountId');
  return typeof accountId === 'string' && accountId.length > 0
    ? accountId
    : null;
}

@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const accountId = readAccountId(req);
    if (accountId) {
      return Promise.resolve(`account:${accountId}`);
    }
    return Promise.resolve(`ip:${resolveClientIp(req)}`);
  }
}
