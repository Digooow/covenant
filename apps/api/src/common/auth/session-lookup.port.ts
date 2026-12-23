import type { AccountRole, SessionAuthState } from '@covenant/shared';

/** Token DI da consulta de sessão usada pelo guard global. */
export const SESSION_LOOKUP = Symbol('SESSION_LOOKUP');

/** O que o guard precisa saber de uma sessão ativa. */
export interface SessionLookupView {
  readonly sidHash: string;
  readonly accountId: string;
  readonly username: string;
  readonly role?: AccountRole;
  readonly familyId: string;
  readonly state: SessionAuthState;
}

/**
 * Contrato que `common/` exige do módulo de auth, para o guard global não
 * importar `modules/auth` (o `AuthModule` provê com o `SessionService`).
 */
export interface SessionLookupPort {
  getCookieNames(): { readonly sessionCookieName: string };
  getSessionByRawSid(
    rawSid: string | undefined,
  ): Promise<SessionLookupView | null>;
}
