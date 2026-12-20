import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma.service';
import { lockAccountLoginMethods } from './account-login-methods';
import {
  ACCOUNT_SESSION_SELECT,
  MAX_PASSKEYS_PER_ACCOUNT,
  PASSKEY_SUMMARY_SELECT,
  type PersistedPasskeySummary,
} from './account.repository';
import type { SessionAccountRecord } from './session.service';

export interface PasskeyCredentialDescriptor {
  readonly credentialId: string;
  transports: string[];
}

export interface AccountPasskeyRegistrationRecord {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly passkeys: readonly PasskeyCredentialDescriptor[];
}

export interface CreatePasskeyParams {
  readonly accountId: string;
  readonly credentialId: string;
  readonly publicKey: string;
  readonly counter: number;
  readonly deviceType: string;
  readonly backedUp: boolean;
  readonly transports: string[];
  readonly label: string;
}

export type DeletePasskeyOutcome =
  'deleted' | 'not_found' | 'last_login_method';

export interface PasskeyAssertionRecord {
  readonly id: string;
  readonly accountId: string;
  readonly credentialId: string;
  readonly publicKey: string;
  readonly counter: number;
  transports: string[];
  readonly account: SessionAccountRecord;
}

@Injectable()
export class PasskeyRepository {
  constructor(private readonly prisma: PrismaService) {}

  listPasskeysByAccount(
    accountId: string,
    limit: number = MAX_PASSKEYS_PER_ACCOUNT,
  ): Promise<PersistedPasskeySummary[]> {
    return this.prisma.accountPasskey.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: PASSKEY_SUMMARY_SELECT,
    });
  }

  /** Não remove a passkey se ela for o último jeito de entrar na conta. */
  deletePasskeyForAccount(
    accountId: string,
    passkeyId: string,
  ): Promise<DeletePasskeyOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const methods = await lockAccountLoginMethods(tx, accountId);
      if (!methods?.passkeyIds.includes(passkeyId)) return 'not_found';
      const hasOtherMethod =
        methods.hasPassword ||
        methods.passkeyIds.length > 1 ||
        methods.oauthProviders.length > 0;
      if (!hasOtherMethod) return 'last_login_method';
      await tx.accountPasskey.delete({ where: { id: passkeyId } });
      return 'deleted';
    });
  }

  findAccountForRegistration(
    accountId: string,
    limit: number = MAX_PASSKEYS_PER_ACCOUNT,
  ): Promise<AccountPasskeyRegistrationRecord | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        id: true,
        username: true,
        email: true,
        passkeys: {
          select: { credentialId: true, transports: true },
          take: limit,
        },
      },
    });
  }

  createPasskey(params: CreatePasskeyParams): Promise<PersistedPasskeySummary> {
    return this.prisma.accountPasskey.create({
      data: {
        accountId: params.accountId,
        credentialId: params.credentialId,
        publicKey: params.publicKey,
        counter: params.counter,
        deviceType: params.deviceType,
        backedUp: params.backedUp,
        transports: params.transports,
        label: params.label,
      },
      select: PASSKEY_SUMMARY_SELECT,
    });
  }

  async findPasskeyDescriptorsForLogin(
    selector: { readonly accountId: string } | { readonly email: string },
    limit: number = MAX_PASSKEYS_PER_ACCOUNT,
  ): Promise<PasskeyCredentialDescriptor[]> {
    const account = await this.prisma.account.findFirst({
      where:
        'accountId' in selector
          ? { id: selector.accountId }
          : { email: selector.email },
      select: {
        passkeys: {
          select: { credentialId: true, transports: true },
          take: limit,
        },
      },
    });

    return account?.passkeys ?? [];
  }

  findByCredentialIdWithAccount(
    credentialId: string,
  ): Promise<PasskeyAssertionRecord | null> {
    return this.prisma.accountPasskey.findUnique({
      where: { credentialId },
      select: {
        id: true,
        accountId: true,
        credentialId: true,
        publicKey: true,
        counter: true,
        transports: true,
        account: {
          select: ACCOUNT_SESSION_SELECT,
        },
      },
    });
  }

  async updateUsage(
    passkeyId: string,
    counter: number,
    lastUsedAt: Date,
  ): Promise<boolean> {
    // WebAuthn: autenticadores sincronizados permanecem em counter=0; acima disso, deve crescer.
    const where =
      counter === 0
        ? { id: passkeyId, counter: 0 }
        : { id: passkeyId, counter: { lt: counter } };
    const updated = await this.prisma.accountPasskey.updateMany({
      where,
      data: { counter, lastUsedAt },
    });
    return updated.count === 1;
  }
}
