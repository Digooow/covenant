import { AccountThrottlerGuard } from './account-throttler.guard';
import { CsrfOriginGuard } from './csrf-origin.guard';
import { IpThrottlerGuard } from './ip-throttler.guard';
import { RbacGuard } from './rbac.guard';
import { SessionAuthGuard } from './session-auth.guard';

/**
 * Ordem dos guards globais (`APP_GUARD`), do primeiro ao último. A ordem é
 * parte da segurança: o teto por IP roda antes de tocar Redis/Postgres na
 * autenticação e no RBAC; a cota por conta fica depois da sessão.
 */
export const GLOBAL_GUARD_CHAIN = [
  CsrfOriginGuard,
  IpThrottlerGuard,
  SessionAuthGuard,
  RbacGuard,
  AccountThrottlerGuard,
] as const;
