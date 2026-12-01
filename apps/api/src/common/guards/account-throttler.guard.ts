import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithAccount } from '../decorators/current-account.decorator';

@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const typedReq = req as unknown as RequestWithAccount;
    if (typedReq.account?.accountId) {
      return Promise.resolve(`account:${typedReq.account.accountId}`);
    }
    const ip =
      typeof req['ip'] === 'string' && req['ip'] ? req['ip'] : 'unknown';
    return Promise.resolve(`ip:${ip}`);
  }
}
