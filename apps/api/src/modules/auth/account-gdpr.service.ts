import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  type AccountDataExport,
  AccountDataExportSchema,
  type AccountRole,
  type DeleteAccountInput,
  WORLD_MAP_IDS,
  formatUnknownError,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { RedisService } from '../../infra/redis.service';
import { S3ObjectStorageAdapter } from '../../infra/s3-object-storage.adapter';
import { combatMatchKey } from '../combat/combat-match.store';
import { craftPendingKey } from '../crafting/crafting-pending.store';
import { devkitBudgetKey } from '../devkit-agent/devkit-agent-security.service';
import { buildLastPositionKey } from '../world/world-last-position.store';
import {
  accountDeleteFailKey,
  mfaFailKey,
  totpSetupKey,
  webauthnRegistrationKey,
} from './account-redis-keys';
import { verifyAccountDeletionReauth } from './account-deletion-reauth.util';
import { AccountRepository } from './account.repository';
import { MfaTotpRepository } from './mfa-totp.repository';
import { SessionService } from './session.service';
import { refreshGraceKey } from './refresh-grace.util';

const DAY_MS = 86_400_000;

type LgpdCleanupStep = 'sessions' | 'redis' | 's3';

export interface ConfirmedAccountDeletion {
  readonly accountId: string;
  readonly input: DeleteAccountInput;
  readonly rawSid?: string;
  readonly rawRefreshToken?: string;
  readonly actorRole?: AccountRole;
  readonly traceId?: string | null;
}

@Injectable()
export class AccountGdprService {
  // Opcional só para não quebrar quem monta o serviço à mão; sem ele a
  // exclusão por HTTP falha fechada (ver confirmAndDeleteAccount).
  @Optional()
  @Inject(MfaTotpRepository)
  private readonly totpRepository?: MfaTotpRepository;

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
    private readonly sessionService: SessionService,
    @Optional() private readonly auditTrail?: AuditTrailService,
    @Optional() private readonly s3?: S3ObjectStorageAdapter,
    @Optional() private readonly logger?: StructuredLoggerService,
  ) {}

  async exportAccountData(
    accountId: string,
    actorRole: AccountRole = 'PLAYER',
    traceId: string | null = null,
  ): Promise<AccountDataExport> {
    const account =
      await this.accountRepository.findExportSnapshotById(accountId);

    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    const exported = AccountDataExportSchema.parse({
      exportedAt: new Date().toISOString(),
      account: this.sessionService.toAccountProfile(account),
      oauthProviders: account.oauthAccounts.map((acc) => ({
        provider: acc.provider,
        email: acc.email,
        linkedAt: acc.createdAt.toISOString(),
      })),
      passkeys: account.passkeys.map((pk) => ({
        id: pk.id,
        label: pk.label,
        deviceType: pk.deviceType,
        backedUp: pk.backedUp,
        createdAt: pk.createdAt.toISOString(),
        lastUsedAt: pk.lastUsedAt?.toISOString() ?? null,
      })),
      characters: account.characters.map((ch) => ({
        id: ch.id,
        name: ch.name,
        originKey: ch.originKey,
        level: ch.level,
        createdAt: ch.createdAt.toISOString(),
        attributes: ch.attributes ?? null,
        skills: ch.skills ?? [],
        inventoryItems: ch.inventoryItems ?? [],
      })),
      books: (account.books ?? []).map((book) => ({
        id: book.id,
        title: book.title,
        status: book.status,
        createdAt: book.createdAt.toISOString(),
      })),
      devkitThreads: (account.devkitThreads ?? []).map((thread) => ({
        id: thread.id,
        title: thread.title,
        status: thread.status,
        createdAt: thread.createdAt.toISOString(),
        messages: thread.messages,
      })),
    });

    await this.auditTrail?.record({
      actorAccountId: account.id,
      actorRole: account.role ?? actorRole,
      action: 'lgpd.account.export',
      resource: `account_sha256:${this.crypto.sha256Hex(accountId)}`,
      outcome: 'SUCCESS',
      traceId,
    });

    return exported;
  }

  /**
   * Caminho HTTP da exclusão: só apaga depois de confirmar o nome de jogador e
   * a reautenticação (senha, TOTP ou login recente), não só o cookie.
   */
  async confirmAndDeleteAccount(
    request: ConfirmedAccountDeletion,
  ): Promise<{ readonly message: string }> {
    if (!this.totpRepository) {
      throw new ServiceUnavailableException(
        'Exclusão de conta indisponível no momento. Tente novamente mais tarde.',
      );
    }
    const account = await this.totpRepository.findForTotpDisable(
      request.accountId,
    );
    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }
    const session = await this.sessionService.getSessionByRawSid(
      request.rawSid,
    );
    const ownSession = session?.accountId === account.id ? session : null;
    await verifyAccountDeletionReauth(
      { redis: this.redis, crypto: this.crypto },
      account,
      request.input,
      ownSession
        ? {
            authenticatedAt: await this.sessionService.getFamilyAuthenticatedAt(
              ownSession.familyId,
            ),
          }
        : null,
    );
    return this.deleteAccount(
      account.id,
      request.rawSid,
      request.rawRefreshToken,
      request.actorRole,
      request.traceId ?? null,
    );
  }

  async deleteAccount(
    accountId: string,
    rawSid?: string,
    rawRefreshToken?: string,
    actorRole: AccountRole = 'PLAYER',
    traceId: string | null = null,
  ): Promise<{ readonly message: string }> {
    const bookKeys =
      await this.accountRepository.findUnpublishedBookContentKeysByAccount(
        accountId,
      );
    const characterIds =
      await this.accountRepository.findCharacterIdsByAccount(accountId);
    const deleted = await this.accountRepository.deleteAccountById(accountId);
    if (!deleted) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    // A conta já saiu do Postgres: daqui em diante nenhuma falha pode virar 500
    // e pular os passos seguintes. Sessões primeiro, porque protegem a conta.
    await this.runCleanupStep('sessions', async () => {
      await this.sessionService.revokeByRawSid(rawSid);
      await this.sessionService.revokeAllForAccount(accountId);
    });
    await this.runCleanupStep('redis', () =>
      this.redis.delKeys(
        ...this.accountRedisKeys(accountId, characterIds, rawRefreshToken),
      ),
    );
    await this.runCleanupStep('s3', () => this.deleteBookObjects(bookKeys));
    await this.auditTrail?.record({
      actorAccountId: null,
      actorRole,
      action: 'lgpd.account.delete',
      resource: `account_sha256:${this.crypto.sha256Hex(accountId)}`,
      outcome: 'SUCCESS',
      traceId,
    });

    return {
      message: 'Conta e dados pessoais eliminados permanentemente (LGPD).',
    };
  }

  private async runCleanupStep(
    step: LgpdCleanupStep,
    run: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger?.emitEvent(
        'error',
        `LGPD cleanup step "${step}" failed after the account was deleted: ${formatUnknownError(error)}`,
        {
          context: AccountGdprService.name,
          errorCode: 'LGPD_CLEANUP_STEP_FAILED',
        },
      );
    }
  }

  /** Tudo que fica no Redis com o id da conta ou de seus personagens, fora as sessões. */
  private accountRedisKeys(
    accountId: string,
    characterIds: readonly string[],
    rawRefreshToken?: string,
  ): string[] {
    const now = Date.now();
    // Mesma chave do WorldLastPositionStore (hash tag `{mapId}`).
    const keys = [
      ...WORLD_MAP_IDS.map((mapId) => buildLastPositionKey(mapId, accountId)),
      totpSetupKey(accountId),
      webauthnRegistrationKey(accountId),
      mfaFailKey(accountId),
      accountDeleteFailKey(accountId),
      combatMatchKey(accountId),
      ...characterIds.map((characterId) => craftPendingKey(characterId)),
      // O orçamento do Devkit vive 24 h: a chave de ontem ainda pode existir.
      devkitBudgetKey(accountId, new Date(now)),
      devkitBudgetKey(accountId, new Date(now - DAY_MS)),
    ];
    if (rawRefreshToken) {
      keys.push(refreshGraceKey(this.crypto.sha256Hex(rawRefreshToken)));
    }
    return keys;
  }

  private async deleteBookObjects(bookKeys: readonly string[]): Promise<void> {
    const s3 = this.s3;
    if (bookKeys.length === 0 || !s3?.isEnabled()) {
      return;
    }
    const bucket = s3.getSavesBucket();
    await Promise.all(
      bookKeys.map((key) =>
        s3.deleteObject(bucket, key).catch((err: unknown) => {
          this.logger?.emitEvent(
            'warn',
            `LGPD S3 cleanup failed for key ${key}: ${formatUnknownError(err)}`,
            {
              context: AccountGdprService.name,
              errorCode: 'LGPD_S3_DELETE_WARN',
            },
          );
        }),
      ),
    );
  }
}
