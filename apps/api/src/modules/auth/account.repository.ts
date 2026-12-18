import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import { findAccountExportCollections } from './account-export-pages';
import { buildAccountExportSelect } from './account-export.select';
import type { SessionAccountRecord } from './session.service';

export const MAX_PASSKEYS_PER_ACCOUNT = 50;
export const MAX_OAUTH_ACCOUNTS_PER_ACCOUNT = 10;

export const ACCOUNT_PROFILE_SELECT = {
  id: true,
  username: true,
  email: true,
  emailVerifiedAt: true,
  mfaEnabled: true,
  role: true,
  lastMapId: true,
  lastX: true,
  lastY: true,
  createdAt: true,
} as const;

export const ACCOUNT_SESSION_SELECT = {
  ...ACCOUNT_PROFILE_SELECT,
  passwordHash: true,
} as const;

export const ACCOUNT_AUTH_SELECT = {
  ...ACCOUNT_SESSION_SELECT,
  totpSecretEncrypted: true,
  passkeys: { select: { id: true }, take: 1 },
} as const;

export const PASSKEY_SUMMARY_SELECT = {
  id: true,
  label: true,
  deviceType: true,
  backedUp: true,
  createdAt: true,
  lastUsedAt: true,
} as const;

export interface AccountAuthRecord extends SessionAccountRecord {
  readonly totpSecretEncrypted: string | null;
  readonly passkeys: readonly { readonly id: string }[];
}

export interface PersistedPasskeySummary {
  readonly id: string;
  readonly label: string;
  readonly deviceType: string;
  readonly backedUp: boolean;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

export interface AccountVerificationIdentity {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly emailVerifiedAt: Date | null;
}

export interface AccountBasicIdentity {
  readonly id: string;
  readonly username: string;
  readonly email: string;
}

export interface PersistedSecurityOverview {
  readonly mfaEnabled: boolean;
  readonly oauthAccounts: readonly { readonly email: string }[];
  readonly passkeys: readonly PersistedPasskeySummary[];
}

export interface PersistedAccountExport extends SessionAccountRecord {
  readonly oauthAccounts: readonly {
    readonly provider: string;
    readonly email: string;
    readonly createdAt: Date;
  }[];
  readonly passkeys: readonly PersistedPasskeySummary[];
  readonly characters: readonly {
    readonly id: string;
    readonly name: string;
    readonly originKey: string;
    readonly level: number;
    readonly createdAt: Date;
  }[];
  readonly books?: readonly {
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly createdAt: Date;
  }[];
  readonly devkitThreads?: readonly {
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly createdAt: Date;
  }[];
}

export interface RegisterAccountParams {
  readonly accountId: string;
  readonly username: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly refreshToken: {
    readonly tokenHash: string;
    readonly familyId: string;
    readonly expiresAt: Date;
  };
  readonly worldOutboxEvent: AuthOutboxCreateInput;
  readonly emailOutboxEvent: AuthOutboxCreateInput;
}

export type RegisterAccountResult =
  | { readonly status: 'conflict' }
  | { readonly status: 'created'; readonly account: SessionAccountRecord };

const BOOK_KEY_PAGE_SIZE = 200;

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

  async findBookContentKeysByAccount(accountId: string): Promise<string[]> {
    const delegate = (
      this.prisma as unknown as {
        book?: {
          findMany: (args: {
            where: { authorAccountId: string; id?: { gt: string } };
            select: { id: true; contentKey: true };
            orderBy: { id: 'asc' };
            take: number;
          }) => Promise<Array<{ id: string; contentKey: string }>>;
        };
      }
    ).book;
    if (!delegate || typeof delegate.findMany !== 'function') {
      return [];
    }
    // Paginado: com `take: 200` fixo, os objetos S3 dos livros além do 200º
    // ficavam órfãos depois da exclusão LGPD.
    const collect = async (after?: string): Promise<string[]> => {
      const rows = await delegate.findMany({
        where: {
          authorAccountId: accountId,
          ...(after && { id: { gt: after } }),
        },
        select: { id: true, contentKey: true },
        orderBy: { id: 'asc' },
        take: BOOK_KEY_PAGE_SIZE,
      });
      const keys = rows.map((row) => row.contentKey);
      const last = rows.at(-1);
      if (rows.length < BOOK_KEY_PAGE_SIZE || !last) return keys;
      return [...keys, ...(await collect(last.id))];
    };
    return collect();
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
