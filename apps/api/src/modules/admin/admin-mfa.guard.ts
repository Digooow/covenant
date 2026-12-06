import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { RequestWithAccount } from '../../common/decorators/current-account.decorator';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { AdminRepository } from './admin.repository';

@Injectable()
export class AdminMfaGuard implements CanActivate {
  private readonly isDevelopment: boolean;

  constructor(
    private readonly adminRepository: AdminRepository,
    config: ConfigService<ApiEnvConfig, true>,
    @Optional() private readonly auditTrail?: AuditTrailService,
  ) {
    this.isDevelopment =
      config.get('NODE_ENV', { infer: true }) === 'development';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<RequestWithAccount & Partial<RequestWithTrace>>();
    const account = req.account;

    if (account?.role !== 'ADMIN') {
      throw new ForbiddenException('Acesso restrito a operadores ADMIN.');
    }

    const status = await this.adminRepository.findAdminSecurityStatus(
      account.accountId,
    );
    if (status?.role !== 'ADMIN') {
      throw new ForbiddenException('Perfil administrativo inválido.');
    }

    if (!status.mfaEnabled && !this.isDevelopment) {
      void this.auditTrail?.record({
        actorAccountId: account.accountId,
        actorRole: account.role,
        action: 'admin.mfa.required',
        resource: req.path ?? '/api/v1/admin',
        outcome: 'DENIED',
        traceId: req.traceId ?? null,
      });
      throw new ForbiddenException(
        'Operadores ADMIN precisam de autenticação em duas etapas (2FA) ativa.',
      );
    }

    return true;
  }
}
