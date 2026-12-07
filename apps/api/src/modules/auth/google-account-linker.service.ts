import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  type AuthSessionResponse,
  SAFE_INTERNAL_ROUTE_PATTERN,
} from '@covenant/shared';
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

const PUBLIC_OAUTH_RETURN_PATHS = new Set(['/', '/inicio', '/personagem']);

export function sanitizeOAuthReturnPath(returnTo?: string): string {
  const trimmed = returnTo?.trim() ?? '';
  if (!trimmed || !SAFE_INTERNAL_ROUTE_PATTERN.test(trimmed)) {
    return '/';
  }
  return trimmed;
}

export function resolvePublicOAuthReturnPath(returnPath: string): string {
  return PUBLIC_OAUTH_RETURN_PATHS.has(returnPath) ? returnPath : '/';
}

function trimTrailingSlash(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }
  return value.slice(0, end);
}

function trimEdgeDelimiters(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && (value[start] === '_' || value[start] === '-')) {
    start += 1;
  }
  while (end > start && (value[end - 1] === '_' || value[end - 1] === '-')) {
    end -= 1;
  }
  return value.slice(start, end);
}

export function buildGoogleRedirectUrl(
  baseRedirect: string,
  returnPath: string,
  query?: Readonly<Record<string, string>>,
): string {
  const normalizedBase = trimTrailingSlash(baseRedirect);
  const safePath = sanitizeOAuthReturnPath(returnPath);
  const search = query ? new URLSearchParams(query).toString() : '';
  return search
    ? `${normalizedBase}${safePath}?${search}`
    : `${normalizedBase}${safePath}`;
}

function normalizeGoogleUsernameSegment(raw: string): string {
  const ascii = raw
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .replaceAll(/[^a-zA-Z0-9_-]/g, '_')
    .replaceAll(/_+/g, '_');
  return trimEdgeDelimiters(ascii).slice(0, 18);
}

function isUsableUsernamePrefix(candidate: string): boolean {
  return (
    candidate.length >= 3 && (candidate.match(/[a-zA-Z0-9]/g)?.length ?? 0) >= 2
  );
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
      if (accountByEmail.emailVerifiedAt === null) {
        return {
          redirectUrl: buildGoogleRedirectUrl(
            baseRedirect,
            resolvePublicOAuthReturnPath(safeReturnPath),
            { authError: 'verify_email_before_google_link' },
          ),
        };
      }

      await this.accountOAuthRepository.createGoogleLink({
        accountId: accountByEmail.id,
        providerAccountId: claims.sub,
        email: claims.email,
      });
      return this.issueAccountSession(
        accountByEmail,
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

    if (!existingOAuth) {
      await this.accountOAuthRepository.createGoogleLink({
        accountId: linkAccountId,
        providerAccountId: claims.sub,
        email: claims.email,
      });
    }

    return {
      redirectUrl: buildGoogleRedirectUrl(baseRedirect, returnPath, {
        googleLinked: '1',
      }),
    };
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
    const fromName = claims.name
      ? normalizeGoogleUsernameSegment(claims.name)
      : '';
    const fromEmail = normalizeGoogleUsernameSegment(
      claims.email.split('@')[0] ?? '',
    );
    let prefix = 'Wanderer';
    if (isUsableUsernamePrefix(fromName)) {
      prefix = fromName;
    } else if (isUsableUsernamePrefix(fromEmail)) {
      prefix = fromEmail;
    }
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
