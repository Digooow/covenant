import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import type { AccountOAuthRepository } from './account-oauth.repository';
import type { AccountSessionIssuer } from './account-session-issuer.service';
import type { AccountRepository } from './account.repository';
import type { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import { GoogleAccountLinker } from './google-account-linker.service';
import type { VerifiedGoogleClaims } from './google-oidc.verifier';

const accountId = '550e8400-e29b-41d4-a716-446655440000';
const baseRedirect = 'https://covenant.test';
const claims = {
  sub: 'google-sub-1',
  email: 'elena@covenant.dev',
  email_verified: true,
} as unknown as VerifiedGoogleClaims;

function createLinker(options: {
  readonly linkAfterConflict: string | null;
  readonly accountByEmail?: Record<string, unknown> | null;
}) {
  let conflicted = false;
  const oauth = {
    findAccountByGoogleAccountId: jest.fn().mockResolvedValue(null),
    findOwnerByGoogleAccountId: jest.fn().mockResolvedValue(null),
    findGoogleLinkByAccountId: jest.fn(() =>
      Promise.resolve(
        conflicted && options.linkAfterConflict
          ? { id: 'oauth-1', providerAccountId: options.linkAfterConflict }
          : null,
      ),
    ),
    createGoogleLink: jest.fn(() => {
      conflicted = true;
      return Promise.resolve('conflict');
    }),
    createGoogleAccountWithOutbox: jest.fn(),
    unlinkGoogleIfOtherAuth: jest.fn().mockResolvedValue('unlinked'),
  };
  const accounts = {
    findAuthRecordByEmail: jest
      .fn()
      .mockResolvedValue(options.accountByEmail ?? null),
  };
  const issuer = {
    issueAuthenticatedOrMfaSession: jest.fn().mockResolvedValue({
      requiresMfa: false,
      sessionSid: 'sid-1',
      refreshToken: 'refresh-1',
      session: {},
    }),
  };
  const outbox = {
    buildAccountRegisteredWorldEvent: jest.fn(() => ({})),
  };
  const linker = new GoogleAccountLinker(
    accounts as unknown as AccountRepository,
    oauth as unknown as AccountOAuthRepository,
    issuer as unknown as AccountSessionIssuer,
    outbox as unknown as AuthOutboxPublisher,
  );
  return { linker, oauth, issuer };
}

describe('GoogleAccountLinker (vínculo Google concorrente, P2002)', () => {
  it('recusa o vínculo quando a corrida deixou outro sub na conta da sessão', async () => {
    const { linker } = createLinker({ linkAfterConflict: 'google-sub-2' });

    const result = await linker.resolveAccount(
      claims,
      accountId,
      null,
      baseRedirect,
    );

    expect(result.redirectUrl).toContain('authError=google_already_linked');
  });

  it('aceita o vínculo quando a requisição concorrente gravou o mesmo sub', async () => {
    const { linker } = createLinker({ linkAfterConflict: claims.sub });

    const result = await linker.resolveAccount(
      claims,
      accountId,
      null,
      baseRedirect,
    );

    expect(result.redirectUrl).toContain('googleLinked=1');
  });

  it('não abre sessão por e-mail quando o conflito deixou outro sub na conta', async () => {
    const { linker, issuer } = createLinker({
      linkAfterConflict: 'google-sub-2',
      accountByEmail: { id: accountId, emailVerifiedAt: new Date() },
    });

    const result = await linker.resolveAccount(
      claims,
      null,
      null,
      baseRedirect,
    );

    expect(result.redirectUrl).toContain('authError=google_already_linked');
    expect(issuer.issueAuthenticatedOrMfaSession).not.toHaveBeenCalled();
  });

  it('abre sessão por e-mail quando o conflito foi o mesmo sub vinculado ao mesmo tempo', async () => {
    const { linker, issuer } = createLinker({
      linkAfterConflict: claims.sub,
      accountByEmail: { id: accountId, emailVerifiedAt: new Date() },
    });

    const result = await linker.resolveAccount(
      claims,
      null,
      null,
      baseRedirect,
    );

    expect(result.sessionSid).toBe('sid-1');
    expect(issuer.issueAuthenticatedOrMfaSession).toHaveBeenCalledTimes(1);
  });

  it('desvincula o Google só quando o repositório confirma outro método de login', async () => {
    const { linker, oauth } = createLinker({ linkAfterConflict: null });

    await expect(linker.unlinkGoogle(accountId)).resolves.toBeUndefined();
    expect(oauth.unlinkGoogleIfOtherAuth).toHaveBeenCalledWith(accountId);

    oauth.unlinkGoogleIfOtherAuth.mockResolvedValueOnce('no_other_auth');
    await expect(linker.unlinkGoogle(accountId)).rejects.toThrow(
      BadRequestException,
    );

    oauth.unlinkGoogleIfOtherAuth.mockResolvedValueOnce('not_found');
    await expect(linker.unlinkGoogle(accountId)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('não retenta username quando P2002 indica conflito de email ou providerAccountId', async () => {
    const { linker, oauth } = createLinker({ linkAfterConflict: null });
    oauth.createGoogleAccountWithOutbox.mockResolvedValueOnce({
      status: 'account_conflict',
    });

    await expect(
      linker.resolveAccount(claims, null, null, baseRedirect),
    ).rejects.toThrow(ConflictException);
    expect(oauth.createGoogleAccountWithOutbox).toHaveBeenCalledTimes(1);
  });
});
