import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import { buildAccountExportSelect } from './account-export.select';
import {
  ACCOUNT_AUTH_SELECT,
  ACCOUNT_SESSION_SELECT,
  type AccountAuthRecord,
  type AccountBasicIdentity,
  type AccountVerificationIdentity,
  MAX_PASSKEYS_PER_ACCOUNT,
  PASSKEY_SUMMARY_SELECT,
  type PersistedAccountExport,
  type PersistedSecurityOverview,
  type RegisterAccountParams,
  type RegisterAccountResult,
} from './account-record.types';
import type { SessionAccountRecord } from './session.service';

export * from './account-record.types';

@Injectable()
export class AccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  findSessionRecordById(
    accountId: string,
  ): Promise<SessionAccountRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: ACCOUNT_SESSION_SELECT,
    });
  }

  findAuthRecordByEmail(email: string): Promise<AccountAuthRecord | null> {
    return this.prisma.account.findUnique({
      where: { email },
      select: ACCOUNT_AUTH_SELECT,
    });
  }

  findVerificationIdentityByEmail(
    email: string,
  ): Promise<AccountVerificationIdentity | null> {
    return this.prisma.account.findUnique({
      where: { email },
      select: { id: true, username: true, email: true, emailVerifiedAt: true },
    });
  }

  findBasicIdentityByEmail(
    email: string,
  ): Promise<AccountBasicIdentity | null> {
    return this.prisma.account.findUnique({
      where: { email },
      select: { id: true, username: true, email: true },
    });
  }

  async registerAccountWithSessionAndOutbox(
    params: RegisterAccountParams,
  ): Promise<RegisterAccountResult> {
    try {
      const account = await this.prisma.$transaction(async (tx) => {
        const created = await tx.account.create({
          data: {
            id: params.accountId,
            username: params.username,
            email: params.email,
            passwordHash: params.passwordHash,
          },
          select: ACCOUNT_SESSION_SELECT,
        });

        await tx.refreshToken.create({
          data: {
            accountId: created.id,
            tokenHash: params.refreshToken.tokenHash,
            familyId: params.refreshToken.familyId,
            expiresAt: params.refreshToken.expiresAt,
          },
        });

        await tx.outboxEvent.create({ data: params.worldOutboxEvent });
        await tx.outboxEvent.create({ data: params.emailOutboxEvent });

        return created;
      });

      return { status: 'created', account };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return { status: 'conflict' };
      }
      throw error;
    }
  }

  async markEmailVerifiedWithOutbox(
    accountId: string,
    outboxEvent: AuthOutboxCreateInput,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: accountId },
        data: { emailVerifiedAt: new Date() },
      });
      await tx.outboxEvent.create({ data: outboxEvent });
    });
  }

  async enqueueOutboxEvent(outboxEvent: AuthOutboxCreateInput): Promise<void> {
    await this.prisma.outboxEvent.create({ data: outboxEvent });
  }

  async resetPasswordAndRevokeTokensWithOutbox(
    accountId: string,
    passwordHash: string,
    outboxEvent: AuthOutboxCreateInput,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: accountId },
        data: { passwordHash },
      });
      await tx.refreshToken.updateMany({
        where: { accountId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.outboxEvent.create({ data: outboxEvent });
    });
  }

  findSecurityOverviewById(
    accountId: string,
  ): Promise<PersistedSecurityOverview | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        mfaEnabled: true,
        oauthAccounts: {
          where: { provider: 'google' },
          select: { email: true },
          take: 1,
        },
        passkeys: {
          orderBy: { createdAt: 'desc' },
          take: MAX_PASSKEYS_PER_ACCOUNT,
          select: PASSKEY_SUMMARY_SELECT,
        },
      },
    });
  }

  findExportSnapshotById(
    accountId: string,
  ): Promise<PersistedAccountExport | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: buildAccountExportSelect(
        ACCOUNT_SESSION_SELECT,
        PASSKEY_SUMMARY_SELECT,
      ),
    });
  }

  async findBookContentKeysByAccount(accountId: string): Promise<string[]> {
    const delegate = (
      this.prisma as unknown as {
        book?: {
          findMany: (args: {
            where: { authorAccountId: string };
            select: { contentKey: true };
            take: number;
          }) => Promise<Array<{ contentKey: string }>>;
        };
      }
    ).book;
    if (!delegate || typeof delegate.findMany !== 'function') {
      return [];
    }
    const rows = await delegate.findMany({
      where: { authorAccountId: accountId },
      select: { contentKey: true },
      take: 200,
    });
    return rows.map((row) => row.contentKey);
  }

  async deleteAccountById(accountId: string): Promise<boolean> {
    try {
      await this.prisma.account.delete({ where: { id: accountId } });
      return true;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        return false;
      }
      throw error;
    }
  }
}
