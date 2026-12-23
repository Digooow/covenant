import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOW_MFA_PENDING_KEY } from '../decorators/allow-mfa-pending.decorator';
import type { RequestWithAccount } from '../decorators/current-account.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { readSessionCookie } from '../http/session-cookie.util';
import {
  SESSION_LOOKUP,
  type SessionLookupPort,
} from '../auth/session-lookup.port';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(SESSION_LOOKUP)
    private readonly sessionService: SessionLookupPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!isPublic) {
      await this.authenticateRequest(context);
    }

    return true;
  }

  private async authenticateRequest(context: ExecutionContext): Promise<void> {
    const req = context.switchToHttp().getRequest<RequestWithAccount>();
    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);

    const session = await this.sessionService.getSessionByRawSid(rawSid);
    if (!session) {
      throw new UnauthorizedException('Sessão ausente ou expirada.');
    }

    const allowMfaPending = this.reflector.getAllAndOverride<boolean>(
      ALLOW_MFA_PENDING_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (session.state === 'MFA_PENDING' && !allowMfaPending) {
      throw new ForbiddenException(
        'Autenticação em duas etapas (2FA) pendente para acessar este recurso.',
      );
    }

    req.account = {
      accountId: session.accountId,
      username: session.username,
      role: session.role ?? 'PLAYER',
      sessionState: session.state,
      familyId: session.familyId,
      sidHash: session.sidHash,
    };
  }
}
