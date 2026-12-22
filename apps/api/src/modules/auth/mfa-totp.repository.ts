import { Injectable, Optional } from '@nestjs/common';
import { OutboxWriteSignal } from '../../infra/outbox-write.signal';
import { PrismaService } from '../../infra/prisma.service';
import { ACCOUNT_SESSION_SELECT } from './account.repository';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import type { SessionAccountRecord } from './session.service';

export interface TotpSetupStateRecord {
  readonly email: string;
  readonly mfaEnabled: boolean;
  readonly totpSecretEncrypted: string | null;
}

export interface AccountContactRecord {
  readonly email: string;
  readonly username: string;
}

export interface MfaChallengeAccountRecord extends SessionAccountRecord {
  readonly totpSecretEncrypted: string | null;
}

export interface TotpDisableAccountRecord {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly passwordHash: string | null;
  readonly mfaEnabled: boolean;
  readonly totpSecretEncrypted: string | null;
}

@Injectable()
export class MfaTotpRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly outboxSignal?: OutboxWriteSignal,
  ) {}

  findTotpSetupState(accountId: string): Promise<TotpSetupStateRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: { email: true, mfaEnabled: true, totpSecretEncrypted: true },
    });
  }

  findAccountContact(accountId: string): Promise<AccountContactRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: { email: true, username: true },
    });
  }

  findForMfaChallenge(
    accountId: string,
  ): Promise<MfaChallengeAccountRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        ...ACCOUNT_SESSION_SELECT,
        totpSecretEncrypted: true,
      },
    });
  }

  findForTotpDisable(
    accountId: string,
  ): Promise<TotpDisableAccountRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        id: true,
        username: true,
        email: true,
        passwordHash: true,
        mfaEnabled: true,
        totpSecretEncrypted: true,
      },
    });
  }

  async enableTotpWithBackupCodesAndOutbox(params: {
    readonly accountId: string;
    readonly secretEncrypted: string;
    readonly codeHashes: readonly string[];
    readonly outboxEvent: AuthOutboxCreateInput;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: params.accountId },
        data: {
          mfaEnabled: true,
          totpSecretEncrypted: params.secretEncrypted,
        },
      });

      await tx.mfaBackupCode.deleteMany({
        where: { accountId: params.accountId },
      });
      await tx.mfaBackupCode.createMany({
        data: params.codeHashes.map((codeHash) => ({
          accountId: params.accountId,
          codeHash,
        })),
      });

      await tx.outboxEvent.create({ data: params.outboxEvent });
      this.outboxSignal?.notify();
    });
  }

  async disableTotpAndOutbox(params: {
    readonly accountId: string;
    readonly outboxEvent: AuthOutboxCreateInput;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.mfaBackupCode.deleteMany({
        where: { accountId: params.accountId },
      });
      await tx.account.update({
        where: { id: params.accountId },
        data: {
          mfaEnabled: false,
          totpSecretEncrypted: null,
        },
      });

      await tx.outboxEvent.create({ data: params.outboxEvent });
      this.outboxSignal?.notify();
    });
  }

  async consumeUnusedBackupCode(
    accountId: string,
    codeHash: string,
  ): Promise<boolean> {
    const match = await this.prisma.mfaBackupCode.findFirst({
      where: { accountId, codeHash, usedAt: null },
      select: { id: true },
    });

    if (!match) {
      return false;
    }

    const updated = await this.prisma.mfaBackupCode.updateMany({
      where: { id: match.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return updated.count === 1;
  }
}
