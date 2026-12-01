import { Optional, Injectable, UnauthorizedException } from '@nestjs/common';
import {
  type AccountDataExport,
  AccountDataExportSchema,
  type AccountRole,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import { RedisService } from '../../infra/redis.service';
import { AccountRepository } from './account.repository';
import { SessionService } from './session.service';

@Injectable()
export class AccountGdprService {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
    private readonly sessionService: SessionService,
    @Optional() private readonly auditTrail?: AuditTrailService,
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
    const deleted = await this.accountRepository.deleteAccountById(accountId);
    if (!deleted) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    if (rawRefreshToken) {
      const tokenHash = this.crypto.sha256Hex(rawRefreshToken);
      await this.redis.delKeys(`refresh_grace:${tokenHash}`);
    }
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
}
