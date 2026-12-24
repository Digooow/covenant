import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import * as argon2 from 'argon2';
import {
  ACCOUNT_DELETE_LOCK_WINDOW_SEC,
  ACCOUNT_DELETE_MAX_FAILURES,
  ACCOUNT_DELETE_RECENT_LOGIN_MS,
  type DeletionReauthAccount,
  type DeletionReauthDeps,
  REAUTH_MESSAGES,
  accountDeleteFailKey,
  verifyAccountDeletionReauth,
} from './account-deletion-reauth.util';
import {
  TOTP_STEP_SEC,
  computeTotpAtCounter,
  decodeBase32,
  generateTotpSecretBase32,
} from './totp-crypto.util';
import { ARGON2_TEST_TIMEOUT_MS } from '../../testing/argon2-test-timeout';

jest.setTimeout(ARGON2_TEST_TIMEOUT_MS);

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const NOW_MS = Date.parse('2026-12-21T12:00:00.000Z');
const PASSWORD = 'SenhaForte123!';

function createDeps(): {
  readonly deps: DeletionReauthDeps;
  readonly delKeys: jest.Mock;
  readonly incrementCounterWithTtl: jest.Mock;
  readonly usedReplayKeys: Set<string>;
} {
  const counters = new Map<string, number>();
  const usedReplayKeys = new Set<string>();
  const incrementCounterWithTtl = jest.fn((key: string) => {
    const next = (counters.get(key) ?? 0) + 1;
    counters.set(key, next);
    return Promise.resolve(next);
  });
  const delKeys = jest.fn((...keys: string[]) => {
    keys.forEach((key) => counters.delete(key));
    return Promise.resolve(keys.length);
  });
  const setStringNxEx = jest.fn((key: string) => {
    const fresh = !usedReplayKeys.has(key);
    usedReplayKeys.add(key);
    return Promise.resolve(fresh);
  });
  const deps: DeletionReauthDeps = {
    redis: { incrementCounterWithTtl, delKeys, setStringNxEx },
    crypto: {
      decryptString: (value: string) => value,
      safeEqualHex: (a: string, b: string) => a === b,
    },
    nowMs: () => NOW_MS,
  };
  return { deps, delKeys, incrementCounterWithTtl, usedReplayKeys };
}

function account(
  overrides: Partial<DeletionReauthAccount> = {},
): DeletionReauthAccount {
  return {
    id: ACCOUNT_ID,
    username: 'KaelNorte',
    passwordHash: null,
    mfaEnabled: false,
    totpSecretEncrypted: null,
    ...overrides,
  };
}

function currentTotp(secretBase32: string): string {
  const step = Math.floor(NOW_MS / 1000 / TOTP_STEP_SEC);
  return computeTotpAtCounter(decodeBase32(secretBase32), step);
}

async function captureError(run: Promise<void>): Promise<unknown> {
  return run.then(
    () => null,
    (error: unknown) => error,
  );
}

describe('verifyAccountDeletionReauth', () => {
  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  });

  it('recusa com 403 quando o nome digitado não confere, sem gastar tentativa', async () => {
    const { deps, incrementCounterWithTtl } = createDeps();

    const error = await captureError(
      verifyAccountDeletionReauth(
        deps,
        account({ passwordHash }),
        { confirmUsername: 'OutraPessoa', password: PASSWORD },
        null,
      ),
    );

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).message).toBe(
      REAUTH_MESSAGES.usernameMismatch,
    );
    expect(incrementCounterWithTtl).not.toHaveBeenCalled();
  });

  it('aceita o nome sem diferenciar maiúsculas e confere a senha da conta', async () => {
    const { deps, delKeys, incrementCounterWithTtl } = createDeps();

    await verifyAccountDeletionReauth(
      deps,
      account({ passwordHash }),
      { confirmUsername: ' kaelnorte ', password: PASSWORD },
      null,
    );

    expect(incrementCounterWithTtl).toHaveBeenCalledWith(
      accountDeleteFailKey(ACCOUNT_ID),
      ACCOUNT_DELETE_LOCK_WINDOW_SEC,
    );
    expect(delKeys).toHaveBeenCalledWith(accountDeleteFailKey(ACCOUNT_ID));
  });

  it('exige a senha em conta com senha, mesmo com sessão recente', async () => {
    const { deps } = createDeps();

    const error = await captureError(
      verifyAccountDeletionReauth(
        deps,
        account({ passwordHash }),
        { confirmUsername: 'KaelNorte' },
        { authenticatedAt: new Date(NOW_MS).toISOString() },
      ),
    );

    expect((error as ForbiddenException).message).toBe(
      REAUTH_MESSAGES.passwordRequired,
    );
  });

  it('bloqueia com 429 uma rajada paralela de senhas erradas acima do limite', async () => {
    const { deps } = createDeps();
    const attempts = ACCOUNT_DELETE_MAX_FAILURES + 3;

    const outcomes = await Promise.allSettled(
      Array.from({ length: attempts }, () =>
        verifyAccountDeletionReauth(
          deps,
          account({ passwordHash }),
          { confirmUsername: 'KaelNorte', password: 'senha-errada' },
          null,
        ),
      ),
    );

    const reasons = outcomes.map((outcome) =>
      outcome.status === 'rejected' ? (outcome.reason as HttpException) : null,
    );
    const forbidden = reasons.filter(
      (reason) => reason?.getStatus() === HttpStatus.FORBIDDEN,
    );
    const throttled = reasons.filter(
      (reason) => reason?.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(forbidden).toHaveLength(ACCOUNT_DELETE_MAX_FAILURES);
    expect(throttled).toHaveLength(3);
  });

  it('em conta sem senha com TOTP exige um código válido e não aceita repetir o mesmo', async () => {
    const { deps } = createDeps();
    const secret = generateTotpSecretBase32();
    const totpAccount = account({
      mfaEnabled: true,
      totpSecretEncrypted: secret,
    });
    const code = currentTotp(secret);

    const missing = await captureError(
      verifyAccountDeletionReauth(
        deps,
        totpAccount,
        { confirmUsername: 'KaelNorte' },
        null,
      ),
    );
    expect((missing as ForbiddenException).message).toBe(
      REAUTH_MESSAGES.totpRequired,
    );

    await verifyAccountDeletionReauth(
      deps,
      totpAccount,
      { confirmUsername: 'KaelNorte', totpCode: code },
      null,
    );
    const replay = await captureError(
      verifyAccountDeletionReauth(
        deps,
        totpAccount,
        { confirmUsername: 'KaelNorte', totpCode: code },
        null,
      ),
    );
    expect((replay as ForbiddenException).message).toBe(
      REAUTH_MESSAGES.totpInvalid,
    );
  });

  it('em conta só com Google ou Passkey aceita sessão criada há menos de 10 minutos', async () => {
    const { deps } = createDeps();
    const recent = new Date(NOW_MS - ACCOUNT_DELETE_RECENT_LOGIN_MS + 1_000);

    await expect(
      verifyAccountDeletionReauth(
        deps,
        account(),
        { confirmUsername: 'KaelNorte' },
        { authenticatedAt: recent.toISOString() },
      ),
    ).resolves.toBeUndefined();
  });

  it('pede novo login quando a sessão é antiga ou não informa quando foi criada', async () => {
    const { deps } = createDeps();
    const stale = new Date(NOW_MS - ACCOUNT_DELETE_RECENT_LOGIN_MS - 1_000);

    for (const session of [
      { authenticatedAt: stale.toISOString() },
      {},
      null,
    ]) {
      const error = await captureError(
        verifyAccountDeletionReauth(
          deps,
          account(),
          { confirmUsername: 'KaelNorte' },
          session,
        ),
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).message).toBe(
        REAUTH_MESSAGES.loginAgain,
      );
    }
  });
});
