import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';

/**
 * Folga do teto por IP em relação ao teto por conta: várias contas legítimas
 * podem sair pelo mesmo IP (NAT de escola, empresa, operadora móvel).
 */
export const IP_THROTTLE_LIMIT_MULTIPLIER = 5;

export function resolveClientIp(req: Record<string, unknown>): string {
  return typeof req['ip'] === 'string' && req['ip'] ? req['ip'] : 'unknown';
}

/**
 * Primeira barreira de taxa, antes de `SessionAuthGuard` e `RbacGuard`.
 * Sem ela, requisições que falham na autenticação (cookie sintético → GET no
 * Redis) ou no RBAC (403 → INSERT no AuditLog) saíam do pipeline antes de
 * qualquer limite. A cota por conta continua em `AccountThrottlerGuard`.
 */
@Injectable()
export class IpThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    return Promise.resolve(`edge-ip:${resolveClientIp(req)}`);
  }

  protected override handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    return super.handleRequest({
      ...requestProps,
      limit: requestProps.limit * IP_THROTTLE_LIMIT_MULTIPLIER,
    });
  }
}
