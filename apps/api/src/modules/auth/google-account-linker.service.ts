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
import {
  buildGoogleRedirectUrl,
  resolvePublicOAuthReturnPath,
  sanitizeOAuthReturnPath,
} from './google-oauth-redirect.util';
import { pickGoogleUsernamePrefix } from './google-username.util';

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
    returnPath = '/',
  ): Promise<GoogleAccountResolutionResult> {
    const safeReturnPath = sanitizeOAuthReturnPath(returnPath);
    if (linkAccountId) {
      return this.linkToExistingSessionAccount(
        claims,
        linkAccountId,
        baseRedirect,
        safeReturnPath,
      );
    }

    const linkedAccount =
      await this.accountOAuthRepository.findAccountByGoogleAccountId(
        claims.sub,
      );

    if (linkedAccount) {
      return this.issueAccountSession(
        linkedAccount,
        baseRedirect,
        safeReturnPath,
      );
    }

    const accountByEmail = await this.accountRepository.findAuthRecordByEmail(
      claims.email,
    );

    if (accountByEmail) {
      return this.linkByVerifiedEmail(
        accountByEmail,
        claims,
        baseRedirect,
        safeReturnPath,
      );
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
      safeReturnPath,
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
    returnPath: string,
  ): Promise<GoogleAccountResolutionResult> {
    const errorPath = resolvePublicOAuthReturnPath(returnPath);
    const existingOAuth =
      await this.accountOAuthRepository.findOwnerByGoogleAccountId(claims.sub);

    if (existingOAuth && existingOAuth.accountId !== linkAccountId) {
      return {
        redirectUrl: buildGoogleRedirectUrl(baseRedirect, errorPath, {
          authError: 'google_already_linked',
        }),
      };
    }

    const existingAccountLink =
      await this.accountOAuthRepository.findGoogleLinkByAccountId(
        linkAccountId,
      );
    if (
      existingAccountLink &&
      existingAccountLink.providerAccountId !== claims.sub
    ) {
      return {
        redirectUrl: buildGoogleRedirectUrl(baseRedirect, errorPath, {
          authError: 'google_already_linked',
        }),
      };
    }

    if (
      !existingOAuth &&
      !(await this.ensureGoogleLink(linkAccountId, claims))
    ) {
      return {
        redirectUrl: buildGoogleRedirectUrl(baseRedirect, errorPath, {
          authError: 'google_already_linked',
        }),
      };
    }

    return {
      redirectUrl: buildGoogleRedirectUrl(baseRedirect, returnPath, {
        googleLinked: '1',
      }),
    };
  }

  private async linkByVerifiedEmail(
    account: AccountAuthRecord,
    claims: VerifiedGoogleClaims,
    baseRedirect: string,
    returnPath: string,
  ): Promise<GoogleAccountResolutionResult> {
    const errorPath = resolvePublicOAuthReturnPath(returnPath);
    if (account.emailVerifiedAt === null) {
      return {
        redirectUrl: buildGoogleRedirectUrl(baseRedirect, errorPath, {
          authError: 'verify_email_before_google_link',
        }),
      };
    }
    if (!(await this.ensureGoogleLink(account.id, claims))) {
      return {
        redirectUrl: buildGoogleRedirectUrl(baseRedirect, errorPath, {
          authError: 'google_already_linked',
        }),
      };
    }
    return this.issueAccountSession(account, baseRedirect, returnPath);
  }

  /**
   * Cria o vínculo Google. Se uma requisição concorrente venceu (P2002), só dá
   * certo quando o vínculo que ficou na conta é deste mesmo `sub`.
   */
  private async ensureGoogleLink(
    accountId: string,
    claims: VerifiedGoogleClaims,
  ): Promise<boolean> {
    const outcome = await this.accountOAuthRepository.createGoogleLink({
      accountId,
      providerAccountId: claims.sub,
      email: claims.email,
    });
    if (outcome === 'created') return true;
    const link =
      await this.accountOAuthRepository.findGoogleLinkByAccountId(accountId);
    return link?.providerAccountId === claims.sub;
  }

  private async issueAccountSession(
    account: AccountAuthRecord,
    baseRedirect: string,
    returnPath: string,
  ): Promise<GoogleAccountResolutionResult> {
    const issued = await this.sessionIssuer.issueAuthenticatedOrMfaSession(
      account,
      'google',
    );

    const redirectUrl = issued.requiresMfa
      ? buildGoogleRedirectUrl(
          baseRedirect,
          resolvePublicOAuthReturnPath(returnPath),
          { mfaPending: '1' },
        )
      : buildGoogleRedirectUrl(baseRedirect, returnPath);

    return {
      redirectUrl,
      sessionSid: issued.sessionSid,
      refreshToken: issued.refreshToken,
      session: issued.session,
    };
  }

  private createNewGoogleAccount(
    claims: VerifiedGoogleClaims,
    traceId: string | null,
  ): Promise<CreatedGoogleAccountRecord> {
    return this.createAccountWithUniqueUsername(
      claims,
      pickGoogleUsernamePrefix(claims),
      traceId,
      0,
    );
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
