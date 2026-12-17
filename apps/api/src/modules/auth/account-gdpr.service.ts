import { Optional, Injectable, UnauthorizedException } from '@nestjs/common';
import {
  type AccountDataExport,
  AccountDataExportSchema,
  type AccountRole,
  WORLD_MAP_IDS,
  formatUnknownError,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { RedisService } from '../../infra/redis.service';
import { S3ObjectStorageAdapter } from '../../infra/s3-object-storage.adapter';
import { buildLastPositionKey } from '../world/world-last-position.store';
import { AccountRepository } from './account.repository';
import { SessionService } from './session.service';
import { refreshGraceKey } from './refresh-grace.util';

@Injectable()
export class AccountGdprService {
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

  async deleteAccount(
    accountId: string,
    rawSid?: string,
    rawRefreshToken?: string,
    actorRole: AccountRole = 'PLAYER',
    traceId: string | null = null,
  ): Promise<{ readonly message: string }> {
    const bookKeys =
      typeof this.accountRepository.findBookContentKeysByAccount === 'function'
        ? await this.accountRepository.findBookContentKeysByAccount(accountId)
        : [];
    const deleted = await this.accountRepository.deleteAccountById(accountId);
    if (!deleted) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    await this.purgeAccountExternalState(accountId, bookKeys, rawRefreshToken);
    await this.sessionService.revokeByRawSid(rawSid);
    await this.sessionService.revokeAllForAccount(accountId);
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

  private async purgeAccountExternalState(
    accountId: string,
    bookKeys: readonly string[],
    rawRefreshToken?: string,
  ): Promise<void> {
    // Mesma chave do WorldLastPositionStore (hash tag `{mapId}`): montada à mão,
    // a chave sem chaves nunca casava e a posição sobrevivia à exclusão LGPD.
    const keysToDelete = WORLD_MAP_IDS.map((mapId) =>
      buildLastPositionKey(mapId, accountId),
    );
    if (rawRefreshToken) {
      keysToDelete.push(
        refreshGraceKey(this.crypto.sha256Hex(rawRefreshToken)),
      );
    }
    await this.redis.delKeys(...keysToDelete);

    const s3 = this.s3;
    if (bookKeys.length === 0 || !s3?.isEnabled()) {
      return;
    }
    const bucket =
      typeof s3.getSavesBucket === 'function'
        ? s3.getSavesBucket()
        : 'covenant-saves';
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
