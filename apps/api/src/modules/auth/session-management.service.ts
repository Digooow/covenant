import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type ActiveSessionsResponse,
  ActiveSessionsResponseSchema,
  type RevokeOtherSessionsResponse,
  RevokeOtherSessionsResponseSchema,
  type SecurityOverviewResponse,
  SecurityOverviewResponseSchema,
  formatUnknownError,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { AppActivityTracker } from '../../infra/app-activity.tracker';
import { RedisService } from '../../infra/redis.service';
import { resolveProvidersAvailability } from './account-session-issuer.service';
import { AccountRepository } from './account.repository';
import { AuthTokenRepository } from './auth-token.repository';
import { SessionService } from './session.service';

const RETENTION_WINDOW_MS = 7 * 86_400_000;
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Checagem barata em memória; a limpeza só roda vencida e com o banco já acordado. */
const PURGE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const PURGE_LOCK_KEY = 'maintenance:session_purge:lock';
const PURGE_LOCK_TTL_SEC = 5 * 60 * 60;

@Injectable()
export class SessionManagementService implements OnModuleInit, OnModuleDestroy {
  private purgeTimer: ReturnType<typeof setInterval> | null = null;
  private lastPurgeMs: number = Date.now();

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly authTokenRepository: AuthTokenRepository,
    private readonly sessionService: SessionService,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    private readonly logger: StructuredLoggerService,
    private readonly activity: AppActivityTracker,
    private readonly redis: RedisService,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') {
      return;
    }
    this.purgeTimer = setInterval(() => {
      void this.runPurgeIfDue();
    }, PURGE_CHECK_INTERVAL_MS);
    this.purgeTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.purgeTimer) {
      clearInterval(this.purgeTimer);
      this.purgeTimer = null;
    }
  }

  async getSecurityOverview(
    accountId: string,
  ): Promise<SecurityOverviewResponse> {
    const account =
      await this.accountRepository.findSecurityOverviewById(accountId);

    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    const providers = resolveProvidersAvailability(this.config);
    const googleLink = account.oauthAccounts[0] ?? null;

    return SecurityOverviewResponseSchema.parse({
      providers: {
        googleEnabled: providers.googleEnabled,
        googleLinked: googleLink !== null,
        googleEmail: googleLink?.email ?? null,
        webauthnEnabled: providers.webauthnEnabled,
      },
      mfaEnabled: account.mfaEnabled,
      passkeys: account.passkeys.map((row) => ({
        id: row.id,
        label: row.label,
        deviceType: row.deviceType,
        backedUp: row.backedUp,
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      })),
    });
  }

  async listActiveSessions(
    accountId: string,
    currentFamilyId: string,
  ): Promise<ActiveSessionsResponse> {
    const rows =
      await this.authTokenRepository.listActiveSessionFamilies(accountId);

    const sessions = rows.map((row) => ({
      familyId: row.familyId,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      isCurrent: row.familyId === currentFamilyId,
    }));

    return ActiveSessionsResponseSchema.parse({ sessions });
  }

  async revokeOtherSessions(
    accountId: string,
    currentFamilyId: string,
  ): Promise<RevokeOtherSessionsResponse> {
    const dbRevoked = await this.authTokenRepository.revokeOtherFamilies(
      accountId,
      currentFamilyId,
    );

    const redisRevoked =
      await this.sessionService.revokeOtherSessionsForAccount(
        accountId,
        currentFamilyId,
      );
    const revokedCount = Math.max(dbRevoked, redisRevoked);

    return RevokeOtherSessionsResponseSchema.parse({
      revokedCount,
      message:
        revokedCount > 0
          ? `${revokedCount} outra(s) sessão(ões) encerrada(s) com sucesso.`
          : 'Nenhuma outra sessão ativa encontrada.',
    });
  }

  purgeExpiredTokensAndEvents(now: Date = new Date()): Promise<{
    readonly deletedRefreshTokens: number;
    readonly deletedOutboxEvents: number;
  }> {
    const cutoff = new Date(now.getTime() - RETENTION_WINDOW_MS);
    return this.authTokenRepository.purgeExpiredTokensAndPublishedOutbox(
      cutoff,
    );
  }

  async runPurgeIfDue(nowMs: number = Date.now()): Promise<boolean> {
    const isDue = nowMs - this.lastPurgeMs >= PURGE_INTERVAL_MS;
    if (!isDue || !this.activity.isWarm(nowMs)) {
      return false;
    }
    const acquired = await this.acquirePurgeLock();
    if (!acquired) {
      return false;
    }
    this.lastPurgeMs = nowMs;
    await this.runScheduledPurge();
    return true;
  }

  async runScheduledPurge(): Promise<void> {
    try {
      const result = await this.purgeExpiredTokensAndEvents();
      if (result.deletedRefreshTokens > 0 || result.deletedOutboxEvents > 0) {
        this.logger.emitEvent(
          'info',
          `Purged ${result.deletedRefreshTokens} expired refresh tokens and ${result.deletedOutboxEvents} outbox events`,
          { context: SessionManagementService.name },
        );
      }
    } catch (error) {
      await this.releasePurgeLock();
      this.logPurgeWarn(
        'Scheduled purge cycle failed',
        'PURGE_EXPIRED_WARN',
        error,
      );
    }
  }

  private async acquirePurgeLock(): Promise<boolean> {
    try {
      return await this.redis.setStringNxEx(
        PURGE_LOCK_KEY,
        PURGE_LOCK_TTL_SEC,
        '1',
      );
    } catch (error) {
      this.logPurgeWarn(
        'Scheduled purge lock unavailable',
        'PURGE_LOCK_ERROR',
        error,
      );
      return false;
    }
  }

  private async releasePurgeLock(): Promise<void> {
    await this.redis.delKeys(PURGE_LOCK_KEY).catch((error: unknown) => {
      this.logPurgeWarn(
        'Scheduled purge lock release failed',
        'PURGE_LOCK_RELEASE_WARN',
        error,
      );
    });
  }

  private logPurgeWarn(
    message: string,
    errorCode: string,
    error: unknown,
  ): void {
    this.logger.emitEvent('warn', `${message}: ${formatUnknownError(error)}`, {
      context: SessionManagementService.name,
      errorCode,
    });
  }
}
