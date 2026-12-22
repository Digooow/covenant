import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type AccountProfile,
  AccountProfileSchema,
  type AccountRole,
  type AuthSessionResponse,
  AuthSessionResponseSchema,
  type MfaMethod,
  type SessionAuthState,
} from '@covenant/shared';
import type { ApiEnvConfig } from '../../config/env.schema';
import { CryptoService } from '../../common/security/crypto.service';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
} from './auth-storage.ports';
import {
  accountSessionsKey,
  deleteIndexedSession,
  familyAuthKey,
  loadAccountSessions,
  readFamilyAuthentication,
  recordFamilyAuthentication,
  sessionKey,
} from './session-index.util';
import { SessionRevocationNotifier } from './session-revocation.notifier';

export interface SessionAccountRecord {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly emailVerifiedAt: Date | null;
  readonly mfaEnabled: boolean;
  readonly role?: AccountRole;
  readonly passwordHash: string | null;
  readonly lastMapId: string;
  readonly lastX: number;
  readonly lastY: number;
  readonly createdAt: Date;
}

export interface ActiveRedisSession {
  readonly sidHash: string;
  readonly accountId: string;
  readonly username: string;
  readonly role?: AccountRole;
  readonly familyId: string;
  readonly state: SessionAuthState;
  readonly mfaMethods: readonly MfaMethod[];
  readonly createdAt: string;
}

const DAY_SEC = 86_400;

@Injectable()
export class SessionService {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly redis: SessionRepository,
    private readonly crypto: CryptoService,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    @Optional() private readonly revocations?: SessionRevocationNotifier,
  ) {}

  getCookieNames(): {
    readonly sessionCookieName: string;
    readonly refreshCookieName: string;
    readonly oauthBindCookieName: string;
    readonly sameSite: 'lax' | 'strict' | 'none';
    readonly domain?: string;
  } {
    const rawSecure = this.config.get('COOKIE_SECURE', { infer: true });
    const rawSameSite = this.config.get('COOKIE_SAMESITE', { infer: true });
    const sameSite =
      rawSameSite === 'none' || rawSameSite === 'strict' ? rawSameSite : 'lax';
    const rawDomain = (
      this.config.get('COOKIE_DOMAIN', { infer: true }) ?? ''
    ).trim();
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

  getSessionTtlSec(): number {
    return this.config.get('SESSION_TTL_SEC', { infer: true });
  }

  getRefreshTtlDays(): number {
    return this.config.get('REFRESH_TTL_DAYS', { infer: true });
  }

  async createSession(input: {
    readonly accountId: string;
    readonly username: string;
    readonly role?: AccountRole;
    readonly familyId: string;
    readonly state: SessionAuthState;
    readonly mfaMethods: readonly MfaMethod[];
    /** Refresh: a família continua e o instante do login original fica. */
    readonly continuesFamily?: boolean;
  }): Promise<{
    readonly rawSid: string;
    readonly session: ActiveRedisSession;
  }> {
    const rawSid = randomBytes(32).toString('base64url');
    const sidHash = this.crypto.sha256Hex(rawSid);
    const ttlSec = this.getSessionTtlSec();

    const session: ActiveRedisSession = {
      sidHash,
      accountId: input.accountId,
      username: input.username,
      role: input.role ?? 'PLAYER',
      familyId: input.familyId,
      state: input.state,
      mfaMethods: input.mfaMethods,
      createdAt: new Date().toISOString(),
    };

    await this.redis.setJsonEx(sessionKey(sidHash), ttlSec, session);
    await this.redis.addToSetWithTtl(
      accountSessionsKey(input.accountId),
      sidHash,
      ttlSec + 60,
    );
    if (!input.continuesFamily) {
      await recordFamilyAuthentication(
        this.redis,
        input.familyId,
        session.createdAt,
        this.getRefreshTtlDays() * DAY_SEC,
      );
    }

    return { rawSid, session };
  }

  /** Instante do último login real da família (sobrevive aos refreshes). */
  getFamilyAuthenticatedAt(familyId: string): Promise<string | null> {
    return readFamilyAuthentication(this.redis, familyId);
  }

  getSessionByRawSid(
    rawSid: string | undefined,
  ): Promise<ActiveRedisSession | null> {
    if (!rawSid || rawSid.length < 20) {
      return Promise.resolve(null);
    }

    const sidHash = this.crypto.sha256Hex(rawSid);
    return this.redis.getJson<ActiveRedisSession>(sessionKey(sidHash));
  }

  toAccountProfile(row: SessionAccountRecord): AccountProfile {
    return AccountProfileSchema.parse({
      id: row.id,
      username: row.username,
      email: row.email,
      emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
      mfaEnabled: row.mfaEnabled,
      hasPassword: row.passwordHash !== null,
      role: row.role ?? 'PLAYER',
      lastMapId: row.lastMapId,
      lastX: row.lastX,
      lastY: row.lastY,
      createdAt: row.createdAt.toISOString(),
    });
  }

  buildAuthSessionResponse(
    account: SessionAccountRecord,
    sessionState: SessionAuthState,
    mfaMethods: readonly MfaMethod[],
  ): AuthSessionResponse {
    return AuthSessionResponseSchema.parse({
      authenticated: true,
      sessionState,
      mfaMethods: [...mfaMethods],
      expiresInSec: this.getSessionTtlSec(),
      account: this.toAccountProfile(account),
    });
  }

  /**
   * Promove uma sessão `MFA_PENDING` para `AUTHENTICATED` somente quando ela
   * pertence à conta que acabou de provar o segundo fator. Sem esse vínculo, um
   * cookie de outra conta poderia ser promovido (bypass de 2FA).
   */
  async promoteVerifiedSession(
    rawSid: string,
    expectedAccountId: string,
  ): Promise<(ActiveRedisSession & { readonly rawSid?: string }) | null> {
    const current = await this.getSessionByRawSid(rawSid);
    if (
      current?.accountId !== expectedAccountId ||
      current.state !== 'MFA_PENDING'
    ) {
      return null;
    }

    const nextRawSid = randomBytes(32).toString('base64url');
    const nextSidHash = this.crypto.sha256Hex(nextRawSid);
    const promoted: ActiveRedisSession = {
      ...current,
      sidHash: nextSidHash,
      state: 'AUTHENTICATED',
    };
    const ttlSec = this.getSessionTtlSec();

    const promotedOk = await this.redis.promoteSession({
      oldKey: sessionKey(current.sidHash),
      newKey: sessionKey(nextSidHash),
      indexKey: accountSessionsKey(current.accountId),
      oldSidHash: current.sidHash,
      newSidHash: nextSidHash,
      expectedAccountId,
      expectedState: 'MFA_PENDING',
      promotedValue: promoted,
      ttlSeconds: ttlSec,
    });
    if (!promotedOk) {
      return null;
    }
    return { ...promoted, rawSid: nextRawSid };
  }

  async revokeByRawSid(rawSid: string | undefined): Promise<void> {
    if (!rawSid || rawSid.length < 20) {
      return;
    }
    const revoked = await deleteIndexedSession<ActiveRedisSession>(
      this.redis,
      this.crypto.sha256Hex(rawSid),
    );
    if (revoked && this.revocations) {
      await this.announceFamilyEndIfLast(revoked);
    }
  }

  async revokeAllForAccount(accountId: string): Promise<void> {
    const indexKey = accountSessionsKey(accountId);
    const sidHashes = await this.redis.getSetMembers(indexKey);
    const sessions = await Promise.all(
      sidHashes.map((sidHash) =>
        this.redis.getJson<ActiveRedisSession>(sessionKey(sidHash)),
      ),
    );
    const keysToDelete = sidHashes.map((sidHash) => sessionKey(sidHash));
    for (const session of sessions) {
      if (session?.familyId) keysToDelete.push(familyAuthKey(session.familyId));
    }
    keysToDelete.push(indexKey);
    await this.redis.delKeys(...new Set(keysToDelete));
    this.revocations?.publish({ kind: 'account', accountId });
  }

  async revokeOtherSessionsForAccount(
    accountId: string,
    currentFamilyId: string,
  ): Promise<number> {
    const indexKey = accountSessionsKey(accountId);
    const keysToDelete = new Set<string>();
    const membersToRemove: string[] = [];
    let revokedCount = 0;

    for (const {
      sidHash,
      session,
    } of await loadAccountSessions<ActiveRedisSession>(this.redis, accountId)) {
      if (!session) {
        membersToRemove.push(sidHash);
        continue;
      }
      if (session.familyId !== currentFamilyId) {
        keysToDelete.add(sessionKey(sidHash));
        keysToDelete.add(familyAuthKey(session.familyId));
        membersToRemove.push(sidHash);
        revokedCount += 1;
      }
    }

    await this.redis.delKeys(...keysToDelete);
    await this.redis.removeSetMembers(indexKey, ...membersToRemove);
    this.revocations?.publish({
      kind: 'other-families',
      accountId,
      keepFamilyId: currentFamilyId,
    });
    return revokedCount;
  }

  /**
   * A rotação (refresh, promoção de MFA) cria a sessão nova antes de apagar a
   * antiga, então a família continua viva e nada é anunciado. No logout não
   * sobra sessão da família: apaga `family_auth` e derruba as conexões dela.
   */
  private async announceFamilyEndIfLast(
    revoked: ActiveRedisSession,
  ): Promise<void> {
    const siblings = await loadAccountSessions<ActiveRedisSession>(
      this.redis,
      revoked.accountId,
    );
    const familyAlive = siblings.some(
      ({ session }) => session?.familyId === revoked.familyId,
    );
    if (familyAlive) {
      return;
    }
    await this.redis.delKeys(familyAuthKey(revoked.familyId));
    this.revocations?.publish({
      kind: 'family',
      accountId: revoked.accountId,
      familyId: revoked.familyId,
    });
  }
}
