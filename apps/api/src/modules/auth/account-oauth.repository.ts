import { Injectable, Optional } from '@nestjs/common';
import type { AccountRole } from '@covenant/shared';
import { Prisma } from '@prisma/client';
import { OutboxWriteSignal } from '../../infra/outbox-write.signal';
import { PrismaService } from '../../infra/prisma.service';
import { lockAccountLoginMethods } from './account-login-methods';
import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import {
  ACCOUNT_AUTH_SELECT,
  ACCOUNT_PROFILE_SELECT,
  type AccountAuthRecord,
} from './account.repository';

// P2002: distingue colisão de username (retentável) de email/providerAccountId.
function classifyUniqueViolation(
  error: unknown,
): 'username_conflict' | 'account_conflict' | null {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return null;
  }
  const target = error.meta?.['target'];
  let fields: string[] = [];
  if (Array.isArray(target)) {
    fields = target.filter(
      (entry): entry is string => typeof entry === 'string',
    );
  } else if (typeof target === 'string') {
    fields = [target];
  }
  return fields.some((field) => field.includes('username'))
    ? 'username_conflict'
    : 'account_conflict';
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
  | { readonly status: 'username_conflict' | 'account_conflict' }
  | {
      readonly status: 'created';
      readonly account: CreatedGoogleAccountRecord;
    };

export type UnlinkGoogleOutcome = 'unlinked' | 'not_found' | 'no_other_auth';

@Injectable()
export class AccountOAuthRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly outboxSignal?: OutboxWriteSignal,
  ) {}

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
      if (classifyUniqueViolation(error) !== null) return 'conflict';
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
        this.outboxSignal?.notify();

        return created;
      });

      return { status: 'created', account };
    } catch (error) {
      const conflict = classifyUniqueViolation(error);
      if (conflict !== null) return { status: conflict };
      throw error;
    }
  }

  /** Só desvincula o Google se a conta tiver outro jeito de entrar. */
  unlinkGoogleIfOtherAuth(accountId: string): Promise<UnlinkGoogleOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const methods = await lockAccountLoginMethods(tx, accountId);
      if (!methods) return 'not_found';
      const hasOtherAuth =
        methods.hasPassword ||
        methods.passkeyIds.length > 0 ||
        methods.oauthProviders.some((provider) => provider !== 'google');
      if (!hasOtherAuth) return 'no_other_auth';
      await tx.accountOAuthAccount.deleteMany({
        where: { accountId, provider: 'google' },
      });
      return 'unlinked';
    });
  }
}
