import {
  createParamDecorator,
  type ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { AccountRole, SessionAuthState } from '@covenant/shared';
import type { Request } from 'express';

export interface AuthenticatedAccount {
  readonly accountId: string;
  readonly username: string;
  readonly role: AccountRole;
  readonly sessionState: SessionAuthState;
  readonly familyId: string;
  readonly sidHash: string;
}

export interface RequestWithAccount extends Request {
  account?: AuthenticatedAccount;
}

export const CurrentAccount = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedAccount => {
    const req = ctx.switchToHttp().getRequest<RequestWithAccount>();
    if (!req.account) {
      throw new UnauthorizedException('Sessão de conta ausente na requisição.');
    }
    return req.account;
  },
);
