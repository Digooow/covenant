import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthSessionResponse } from '@covenant/shared';
import {
  AccountOAuthRepository,
  type CreatedGoogleAccountRecord,
} from './account-oauth.repository';
import { AccountSessionIssuer } from './account-session-issuer.service';
import {
  type AccountAuthRecord,
  AccountRepository,
} from './account.repository';
import { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import type { VerifiedGoogleClaims } from './google-oidc.verifier';

export interface GoogleAccountResolutionResult {
  readonly redirectUrl: string;
  readonly sessionSid?: string;
  readonly refreshToken?: string | null;
  readonly session?: AuthSessionResponse;
}

@Injectable()
export class GoogleAccountLinker {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly accountOAuthRepository: AccountOAuthRepository,
    private readonly sessionIssuer: AccountSessionIssuer,
    private readonly outboxPublisher: AuthOutboxPublisher,
  ) {}

  async resolveAccount(
    claims: VerifiedGoogleClaims,
    linkAccountId: string | null,
    traceId: string | null,
    baseRedirect: string,
  ): Promise<GoogleAccountResolutionResult> {
    if (linkAccountId) {
      return this.linkToExistingSessionAccount(
        claims,
        linkAccountId,
        baseRedirect,
      );
    }

    const linkedAccount =
      await this.accountOAuthRepository.findAccountByGoogleAccountId(
        claims.sub,
      );

    if (linkedAccount) {
      return this.issueAccountSession(linkedAccount, baseRedirect);
    }

    const accountByEmail = await this.accountRepository.findAuthRecordByEmail(
      claims.email,
    );

    if (accountByEmail) {
      if (accountByEmail.emailVerifiedAt === null) {
        return {
          redirectUrl: `${baseRedirect}/?authError=verify_email_before_google_link`,
        };
      }

      await this.accountOAuthRepository.createGoogleLink({
        accountId: accountByEmail.id,
        providerAccountId: claims.sub,
        email: claims.email,
      });
      return this.issueAccountSession(accountByEmail, baseRedirect);
    }

    const createdAccount = await this.createNewGoogleAccount(claims, traceId);
    this.sessionIssuer.recordRegistration('google');
    return this.issueAccountSession(
      {
        ...createdAccount,
        totpSecretEncrypted: null,
        passwordHash: null,
        passkeys: [],
      },
      baseRedirect,
    );
  }

  async unlinkGoogle(accountId: string): Promise<void> {
    const account =
      await this.accountOAuthRepository.findUnlinkCandidates(accountId);

    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    const hasOtherAuth =
      account.passwordHash !== null ||
      account.passkeys.length > 0 ||
      account.oauthAccounts.some((acc) => acc.provider !== 'google');

    if (!hasOtherAuth) {
      throw new BadRequestException(
        'Defina uma senha ou cadastre uma Passkey antes de desvincular sua conta Google.',
      );
    }

    await this.accountOAuthRepository.deleteGoogleLinks(accountId);
  }

  private async linkToExistingSessionAccount(
    claims: VerifiedGoogleClaims,
    linkAccountId: string,
    baseRedirect: string,
  ): Promise<GoogleAccountResolutionResult> {
    const existingOAuth =
      await this.accountOAuthRepository.findOwnerByGoogleAccountId(claims.sub);

    if (existingOAuth && existingOAuth.accountId !== linkAccountId) {
      return {
        redirectUrl: `${baseRedirect}/?authError=google_already_linked`,
      };
    }

    if (!existingOAuth) {
      await this.accountOAuthRepository.createGoogleLink({
        accountId: linkAccountId,
        providerAccountId: claims.sub,
        email: claims.email,
      });
    }

    return { redirectUrl: `${baseRedirect}/?googleLinked=1` };
  }

  private async issueAccountSession(
    account: AccountAuthRecord,
    baseRedirect: string,
  ): Promise<GoogleAccountResolutionResult> {
    const issued = await this.sessionIssuer.issueAuthenticatedOrMfaSession(
      account,
      'google',
    );

    return {
      redirectUrl: issued.requiresMfa
        ? `${baseRedirect}/?mfaPending=1`
        : `${baseRedirect}/`,
      sessionSid: issued.sessionSid,
      refreshToken: issued.refreshToken,
      session: issued.session,
    };
  }

  private createNewGoogleAccount(
    claims: VerifiedGoogleClaims,
    traceId: string | null,
  ): Promise<CreatedGoogleAccountRecord> {
    const baseName = (claims.name ?? claims.email.split('@')[0] ?? 'Wanderer')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 18);
    const prefix = baseName.length >= 3 ? baseName : 'Wanderer';
    return this.createAccountWithUniqueUsername(claims, prefix, traceId, 0);
  }

  private async createAccountWithUniqueUsername(
    claims: VerifiedGoogleClaims,
    prefix: string,
    traceId: string | null,
    attempt: number,
  ): Promise<CreatedGoogleAccountRecord> {
    if (attempt >= 4) {
      throw new ConflictException(
        'Não foi possível reservar nome de jogador único para conta Google.',
      );
    }

    const candidateUsername = (
      attempt === 0 ? prefix : `${prefix}_${randomBytes(2).toString('hex')}`
    ).slice(0, 24);
    const accountId = randomUUID();
    const outboxEvent = this.outboxPublisher.buildAccountRegisteredWorldEvent({
      accountId,
      username: candidateUsername,
      traceId,
    });

    const result =
      await this.accountOAuthRepository.createGoogleAccountWithOutbox({
        accountId,
        username: candidateUsername,
        providerAccountId: claims.sub,
        email: claims.email,
        outboxEvent,
      });

    if (result.status === 'conflict') {
      return this.createAccountWithUniqueUsername(
        claims,
        prefix,
        traceId,
        attempt + 1,
      );
    }

    return result.account;
  }
}
