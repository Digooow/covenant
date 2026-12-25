import { Injectable, Optional } from '@nestjs/common';
import { CHARACTER_MAX_PER_ACCOUNT } from '@covenant/shared';
import { Prisma } from '@prisma/client';
import { OutboxWriteSignal } from '../../infra/outbox-write.signal';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import { findAccountExportCollections } from './account-export-pages';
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

const BOOK_KEY_PAGE_SIZE = 200;

@Injectable()
export class AccountRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly outboxSignal?: OutboxWriteSignal,
  ) {}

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
        this.outboxSignal?.notify();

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
      this.outboxSignal?.notify();
    });
  }

  async enqueueOutboxEvent(outboxEvent: AuthOutboxCreateInput): Promise<void> {
    await this.prisma.outboxEvent.create({ data: outboxEvent });
    this.outboxSignal?.notify();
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
      this.outboxSignal?.notify();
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

  async findExportSnapshotById(
    accountId: string,
  ): Promise<PersistedAccountExport | null> {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: buildAccountExportSelect(
        ACCOUNT_SESSION_SELECT,
        PASSKEY_SUMMARY_SELECT,
      ),
    });
    if (!account) return null;
    const collections = await findAccountExportCollections(
      this.prisma,
      accountId,
    );
    return { ...account, ...collections };
  }

  async findUnpublishedBookContentKeysByAccount(
    accountId: string,
  ): Promise<string[]> {
    // Livros PUBLISHED pertencem à biblioteca do servidor e são anonimizados (ON DELETE SET NULL).
    // Apenas rascunhos/assinados não publicados têm seus objetos S3 removidos na exclusão LGPD.
    const acc: string[] = [];
    const collect = async (after?: string): Promise<void> => {
      const rows = await this.prisma.book.findMany({
        where: {
          authorAccountId: accountId,
          status: { not: 'PUBLISHED' },
          ...(after && { id: { gt: after } }),
        },
        select: { id: true, contentKey: true },
        orderBy: { id: 'asc' },
        take: BOOK_KEY_PAGE_SIZE,
      });
      for (const row of rows) acc.push(row.contentKey);
      const last = rows.at(-1);
      if (rows.length >= BOOK_KEY_PAGE_SIZE && last) await collect(last.id);
    };
    await collect();
    return acc;
  }

  async findCharacterIdsByAccount(accountId: string): Promise<string[]> {
    const rows = await this.prisma.character.findMany({
      where: { accountId },
      select: { id: true },
      take: CHARACTER_MAX_PER_ACCOUNT,
    });
    return rows.map((row) => row.id);
  }

  async deleteAccountById(accountId: string): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.book.deleteMany({
          where: { authorAccountId: accountId, status: { not: 'PUBLISHED' } },
        });
        await tx.account.delete({ where: { id: accountId } });
      });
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
