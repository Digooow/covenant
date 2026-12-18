import { Injectable } from '@nestjs/common';
import type { AccountRole } from '@covenant/shared';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import {
  ACCOUNT_AUTH_SELECT,
  ACCOUNT_PROFILE_SELECT,
  type AccountAuthRecord,
  MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
} from './account.repository';

// P2002: violou um @@unique. Com @@unique([accountId, provider]), dois vínculos
// Google simultâneos na mesma conta também caem aqui em vez de virar 500.
function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export interface CreatedGoogleAccountRecord {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly emailVerifiedAt: Date | null;
  readonly mfaEnabled: boolean;
  readonly role?: AccountRole;
  readonly lastMapId: string;
  readonly lastX: number;
  readonly lastY: number;
  readonly createdAt: Date;
}

export type CreateGoogleAccountResult =
  | { readonly status: 'conflict' }
  | {
      readonly status: 'created';
      readonly account: CreatedGoogleAccountRecord;
    };

export interface UnlinkCandidatesRecord {
  readonly passwordHash: string | null;
  readonly passkeys: readonly { readonly id: string }[];
  readonly oauthAccounts: readonly {
    readonly id: string;
    readonly provider: string;
  }[];
}

@Injectable()
export class AccountOAuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAccountByGoogleAccountId(
    providerAccountId: string,
  ): Promise<AccountAuthRecord | null> {
    const linkedOAuth = await this.prisma.accountOAuthAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider: 'google',
          providerAccountId,
        },
      },
      select: {
        account: {
          select: ACCOUNT_AUTH_SELECT,
        },
      },
    });
    return linkedOAuth?.account ?? null;
  }

  findOwnerByGoogleAccountId(
    providerAccountId: string,
  ): Promise<{ readonly accountId: string } | null> {
    return this.prisma.accountOAuthAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider: 'google',
          providerAccountId,
        },
      },
      select: { accountId: true },
    });
  }

  findGoogleLinkByAccountId(accountId: string): Promise<{
    readonly id: string;
    readonly providerAccountId: string;
  } | null> {
    return this.prisma.accountOAuthAccount.findFirst({
      where: { accountId, provider: 'google' },
      select: { id: true, providerAccountId: true },
    });
  }

  async createGoogleLink(params: {
    readonly accountId: string;
    readonly providerAccountId: string;
    readonly email: string;
  }): Promise<'created' | 'conflict'> {
    try {
      await this.prisma.accountOAuthAccount.create({
        data: {
          accountId: params.accountId,
          provider: 'google',
          providerAccountId: params.providerAccountId,
          email: params.email,
        },
      });
      return 'created';
    } catch (error) {
      if (isUniqueViolation(error)) return 'conflict';
      throw error;
    }
  }

  async createGoogleAccountWithOutbox(params: {
    readonly accountId: string;
    readonly username: string;
    readonly providerAccountId: string;
    readonly email: string;
    readonly outboxEvent: AuthOutboxCreateInput;
  }): Promise<CreateGoogleAccountResult> {
    try {
      const account = await this.prisma.$transaction(async (tx) => {
        const created = await tx.account.create({
          data: {
            id: params.accountId,
            username: params.username,
            email: params.email,
            passwordHash: null,
            emailVerifiedAt: new Date(),
          },
          select: ACCOUNT_PROFILE_SELECT,
        });

        await tx.accountOAuthAccount.create({
          data: {
            accountId: created.id,
            provider: 'google',
            providerAccountId: params.providerAccountId,
            email: params.email,
          },
        });

        await tx.outboxEvent.create({ data: params.outboxEvent });

        return created;
      });

      return { status: 'created', account };
    } catch (error) {
      if (isUniqueViolation(error)) return { status: 'conflict' };
      throw error;
    }
  }

  findUnlinkCandidates(
    accountId: string,
  ): Promise<UnlinkCandidatesRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        passwordHash: true,
        passkeys: { select: { id: true }, take: 1 },
        oauthAccounts: {
          select: { id: true, provider: true },
          take: MAX_OAUTH_ACCOUNTS_PER_ACCOUNT,
        },
      },
    });
  }

  async deleteGoogleLinks(accountId: string): Promise<void> {
    await this.prisma.accountOAuthAccount.deleteMany({
      where: { accountId, provider: 'google' },
    });
  }
}
