import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import {
  type SessionBootstrapResponse,
  SessionBootstrapResponseSchema,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { RedisService } from '../../infra/redis.service';
import {
  AccountSessionIssuer,
  type AuthSessionWithCookies,
} from './account-session-issuer.service';
import { AccountRepository } from './account.repository';
import { AuthTokenRepository } from './auth-token.repository';
import { type SessionAccountRecord, SessionService } from './session.service';

const REFRESH_GRACE_TTL_SEC = 10;

interface RefreshGraceEnvelope {
  readonly accountId: string;
  readonly familyId: string;
  readonly sessionSid: string;
  readonly refreshToken: string;
}

export const REFRESH_GRACE_POLL_DELAYS_MS: readonly number[] = [
  40, 80, 160, 320,
];

@Injectable()
export class TokenRefreshService {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly authTokenRepository: AuthTokenRepository,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
    private readonly sessionService: SessionService,
    private readonly sessionIssuer: AccountSessionIssuer,
    private readonly logger: StructuredLoggerService,
    @Optional() private readonly auditTrail?: AuditTrailService,
  ) {}

  async getSessionBootstrap(
    rawSid: string | undefined,
    rawRefreshToken: string | undefined,
  ): Promise<SessionBootstrapResponse> {
    const activeSession = await this.sessionService.getSessionByRawSid(rawSid);
    if (!activeSession) {
      return SessionBootstrapResponseSchema.parse({
        authenticated: false,
        canRefresh: Boolean(rawRefreshToken && rawRefreshToken.length >= 20),
      });
    }

    const account = await this.accountRepository.findSessionRecordById(
      activeSession.accountId,
    );

    if (!account) {
      await this.sessionService.revokeByRawSid(rawSid);
      return SessionBootstrapResponseSchema.parse({
        authenticated: false,
        canRefresh: false,
      });
    }

    return this.sessionService.buildAuthSessionResponse(
      account,
      activeSession.state,
      activeSession.mfaMethods,
    );
  }

  async refresh(
    rawRefreshToken: string | undefined,
    previousRawSid?: string,
  ): Promise<AuthSessionWithCookies> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token ausente.');
    }

    const tokenHash = this.crypto.sha256Hex(rawRefreshToken);
    const existing =
      await this.authTokenRepository.findByTokenHashWithAccount(tokenHash);

    if (!existing) {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }

    if (existing.revokedAt !== null) {
      return this.handleRevokedRefreshToken(existing, tokenHash);
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Sessão expirada.');
    }

    const nextRawRefresh = this.sessionIssuer.generateOpaqueRefreshToken();
    const nextHash = this.crypto.sha256Hex(nextRawRefresh);
    const nextExpiry = this.sessionIssuer.computeRefreshExpiry();

    const rotated = await this.authTokenRepository.rotateRefreshToken({
      existingId: existing.id,
      accountId: existing.accountId,
      familyId: existing.familyId,
      nextTokenHash: nextHash,
      nextExpiresAt: nextExpiry,
    });

    if (!rotated) {
      const grace = await this.waitForRefreshGrace(
        tokenHash,
        existing.account,
        existing.familyId,
      );
      if (grace) {
        return grace;
      }
      throw new UnauthorizedException('Sessão concorrente revogada.');
    }

    return this.issueRotatedSession({
      account: existing.account,
      familyId: existing.familyId,
      tokenHash,
      nextRawRefresh,
      previousRawSid,
    });
  }

  private async issueRotatedSession(params: {
    readonly account: SessionAccountRecord;
    readonly familyId: string;
    readonly tokenHash: string;
    readonly nextRawRefresh: string;
    readonly previousRawSid?: string;
  }): Promise<AuthSessionWithCookies> {
    const { account, familyId, tokenHash, nextRawRefresh, previousRawSid } =
      params;
    const { rawSid, session } = await this.sessionService.createSession({
      accountId: account.id,
      username: account.username,
      role: account.role ?? 'PLAYER',
      familyId,
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });

    const graceToken = this.crypto.encryptJson({
      accountId: account.id,
      familyId,
      sessionSid: rawSid,
      refreshToken: nextRawRefresh,
    } satisfies RefreshGraceEnvelope);
    await this.redis.setStringEx(
      this.refreshGraceKey(tokenHash),
      REFRESH_GRACE_TTL_SEC,
      graceToken,
    );
    await this.sessionService.revokeByRawSid(previousRawSid);

    return {
      session: this.sessionService.buildAuthSessionResponse(
        account,
        session.state,
        session.mfaMethods,
      ),
      sessionSid: rawSid,
      refreshToken: nextRawRefresh,
    };
  }

  async logout(
    rawSid: string | undefined,
    rawRefreshToken: string | undefined,
  ): Promise<void> {
    await this.sessionService.revokeByRawSid(rawSid);

    if (!rawRefreshToken) {
      return;
    }

    const tokenHash = this.crypto.sha256Hex(rawRefreshToken);
    await this.redis.delKeys(this.refreshGraceKey(tokenHash));
    const familyId =
      await this.authTokenRepository.findFamilyIdByTokenHash(tokenHash);

    if (familyId) {
      await this.authTokenRepository.revokeFamily(familyId);
    }
  }

  private async handleRevokedRefreshToken(
    existing: {
      readonly accountId: string;
      readonly familyId: string;
      readonly expiresAt: Date;
      readonly account: SessionAccountRecord;
    },
    tokenHash: string,
  ): Promise<AuthSessionWithCookies> {
    if (existing.expiresAt.getTime() > Date.now()) {
      const graceResult = await this.waitForRefreshGrace(
        tokenHash,
        existing.account,
        existing.familyId,
      );
      if (graceResult) {
        return graceResult;
      }
    }

    await this.authTokenRepository.revokeFamily(existing.familyId);
    await this.sessionService.revokeAllForAccount(existing.accountId);
    await this.auditTrail?.record({
      actorAccountId: existing.accountId,
      actorRole: existing.account.role ?? 'PLAYER',
      action: 'auth.refresh.reuse_detected',
      resource: `family:${existing.familyId}`,
      outcome: 'DENIED',
    });
    this.logger.emitEvent(
      'warn',
      `Refresh token reuse detected for account ${existing.accountId}`,
      {
        context: TokenRefreshService.name,
        errorCode: 'REFRESH_REUSE_DETECTED',
      },
    );
    throw new UnauthorizedException(
      'Sessão revogada por segurança. Faça login novamente.',
    );
  }

  private async tryResolveRefreshGrace(
    tokenHash: string,
    account: SessionAccountRecord,
    familyId: string,
  ): Promise<AuthSessionWithCookies | null> {
    const rawEncrypted = await this.redis.getString(
      this.refreshGraceKey(tokenHash),
    );
    if (!rawEncrypted) {
      return null;
    }

    try {
      const grace = this.crypto.decryptJson<RefreshGraceEnvelope>(rawEncrypted);
      if (
        grace.accountId !== account.id ||
        grace.familyId !== familyId ||
        !grace.sessionSid ||
        !grace.refreshToken
      ) {
        return null;
      }

      const activeGraceSession = await this.sessionService.getSessionByRawSid(
        grace.sessionSid,
      );
      if (
        activeGraceSession?.accountId !== account.id ||
        activeGraceSession.familyId !== familyId
      ) {
        return null;
      }

      this.logger.emitEvent(
        'info',
        `Refresh grace window served concurrent request for account ${account.id}`,
        {
          context: TokenRefreshService.name,
          errorCode: 'REFRESH_GRACE_REPLAYED',
        },
      );

      return {
        session: this.sessionService.buildAuthSessionResponse(
          account,
          activeGraceSession.state,
          activeGraceSession.mfaMethods,
        ),
        sessionSid: grace.sessionSid,
        refreshToken: grace.refreshToken,
      };
    } catch {
      return null;
    }
  }

  private async waitForRefreshGrace(
    tokenHash: string,
    account: SessionAccountRecord,
    familyId: string,
  ): Promise<AuthSessionWithCookies | null> {
    const first = await this.tryResolveRefreshGrace(
      tokenHash,
      account,
      familyId,
    );
    if (first) {
      return first;
    }
    return this.pollRefreshGrace(tokenHash, account, familyId, 0);
  }

  /**
   * A rotação grava no banco antes de criar a sessão e a chave de grace no
   * Redis. Com Redis remoto isso passa fácil de 40 ms, e a segunda aba caía em
   * "reuso detectado", revogando a família inteira. Espera até ~600 ms.
   */
  private async pollRefreshGrace(
    tokenHash: string,
    account: SessionAccountRecord,
    familyId: string,
    attempt: number,
  ): Promise<AuthSessionWithCookies | null> {
    const delayMs = REFRESH_GRACE_POLL_DELAYS_MS[attempt];
    if (delayMs === undefined) {
      return null;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const grace = await this.tryResolveRefreshGrace(
      tokenHash,
      account,
      familyId,
    );
    return (
      grace ?? this.pollRefreshGrace(tokenHash, account, familyId, attempt + 1)
    );
  }

  private refreshGraceKey(tokenHash: string): string {
    return `refresh_grace:${tokenHash}`;
  }
}
