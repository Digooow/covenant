import type { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';

export interface SessionCookieNames {
  readonly sessionCookieName: string;
  readonly refreshCookieName: string;
  readonly oauthBindCookieName: string;
  readonly sameSite: 'lax' | 'strict' | 'none';
  readonly domain?: string;
}

/**
 * Nomes e atributos dos cookies de auth. `__Host-` só quando o cookie é seguro,
 * sem domínio e sem `SameSite=None`; `__Secure-` sempre que é seguro.
 */
export function resolveSessionCookieNames(
  config: ConfigService<ApiEnvConfig, true>,
): SessionCookieNames {
  const rawSecure = config.get('COOKIE_SECURE', { infer: true });
  const rawSameSite = config.get('COOKIE_SAMESITE', { infer: true });
  const sameSite =
    rawSameSite === 'none' || rawSameSite === 'strict' ? rawSameSite : 'lax';
  const rawDomain = (config.get('COOKIE_DOMAIN', { infer: true }) ?? '').trim();
  const secure = rawSecure || sameSite === 'none';
  const domain = rawDomain.length > 0 ? rawDomain : undefined;
  const useHostPrefix = secure && !domain && sameSite !== 'none';

  return {
    sessionCookieName: useHostPrefix
      ? '__Host-covenant_session'
      : 'covenant_session',
    refreshCookieName: secure
      ? '__Secure-covenant_refresh'
      : 'covenant_refresh',
    oauthBindCookieName: secure
      ? '__Secure-covenant_oauth_bind'
      : 'covenant_oauth_bind',
    sameSite,
    ...(domain ? { domain } : {}),
  };
}
