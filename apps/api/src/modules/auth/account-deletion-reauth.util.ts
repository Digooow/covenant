import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import type { DeleteAccountInput } from '@covenant/shared';
import * as argon2 from 'argon2';
import type { CryptoService } from '../../common/security/crypto.service';
import type { RedisService } from '../../infra/redis.service';
import { accountDeleteFailKey } from './account-redis-keys';
import { reserveMfaAttempt } from './mfa-lockout.util';
import type { TotpDisableAccountRecord } from './mfa-totp.repository';
import { findMatchingTotpStep } from './totp-crypto.util';

export { accountDeleteFailKey } from './account-redis-keys';

/** Contas sem senha nem TOTP só excluem com login feito há menos que isto. */
export const ACCOUNT_DELETE_RECENT_LOGIN_MS = 10 * 60_000;
export const ACCOUNT_DELETE_MAX_FAILURES = 5;
export const ACCOUNT_DELETE_LOCK_WINDOW_SEC = 300;
/** Mesma janela anti-replay do MfaTotpService (o passo TOTP vale 30 s ± 1). */
const TOTP_REPLAY_TTL_SEC = 90;

export const REAUTH_MESSAGES = {
  usernameMismatch:
    'O nome de jogador digitado não confere com a sua conta. Nada foi excluído.',
  passwordRequired: 'Informe sua senha atual para excluir a conta.',
  passwordInvalid: 'Senha incorreta. Nada foi excluído.',
  totpRequired:
    'Informe o código de 6 dígitos do seu app autenticador para excluir a conta.',
  totpInvalid: 'Código do autenticador inválido. Nada foi excluído.',
  loginAgain:
    'Por segurança, saia e entre de novo na sua conta e exclua em até 10 minutos depois do login.',
  tooManyAttempts:
    'Muitas tentativas de confirmação falharam. Aguarde 5 minutos antes de tentar novamente.',
} as const;

export type DeletionReauthAccount = Pick<
  TotpDisableAccountRecord,
  'id' | 'username' | 'passwordHash' | 'mfaEnabled' | 'totpSecretEncrypted'
>;

export interface DeletionReauthDeps {
  readonly redis: Pick<
    RedisService,
    'incrementCounterWithTtl' | 'delKeys' | 'setStringNxEx'
  >;
  readonly crypto: Pick<CryptoService, 'decryptString' | 'safeEqualHex'>;
  readonly nowMs?: () => number;
}

/** A sessão que fez o pedido, já conferida como da mesma conta. */
export interface DeletionReauthSession {
  /** Último login real da família da sessão (não muda no refresh). */
  readonly authenticatedAt?: string | null;
}

/**
 * Prova de que quem pede a exclusão é o dono da conta, não só quem tem o
 * cookie: confere o nome digitado e exige senha, TOTP ou login recente.
 * Cada tentativa de senha ou TOTP é reservada antes da verificação, então uma
 * rajada paralela não passa do limite.
 */
export async function verifyAccountDeletionReauth(
  deps: DeletionReauthDeps,
  account: DeletionReauthAccount,
  input: DeleteAccountInput,
  session: DeletionReauthSession | null,
): Promise<void> {
  if (!isSameUsername(account.username, input.confirmUsername)) {
    throw new ForbiddenException(REAUTH_MESSAGES.usernameMismatch);
  }
  if (account.passwordHash) {
    await verifyPassword(deps, account.id, account.passwordHash, input);
    return;
  }
  if (account.mfaEnabled && account.totpSecretEncrypted) {
    await verifyTotp(deps, account.id, account.totpSecretEncrypted, input);
    return;
  }
  assertRecentLogin(deps, session);
}

function isSameUsername(stored: string, typed: string): boolean {
  return stored.trim().toLowerCase() === typed.trim().toLowerCase();
}

async function verifyPassword(
  deps: DeletionReauthDeps,
  accountId: string,
  passwordHash: string,
  input: DeleteAccountInput,
): Promise<void> {
  if (!input.password) {
    throw new ForbiddenException(REAUTH_MESSAGES.passwordRequired);
  }
  const failKey = await reservePasswordAttempt(deps, accountId);
  const valid = await argon2.verify(passwordHash, input.password);
  if (!valid) {
    throw new ForbiddenException(REAUTH_MESSAGES.passwordInvalid);
  }
  await deps.redis.delKeys(failKey);
}

async function reservePasswordAttempt(
  deps: DeletionReauthDeps,
  accountId: string,
): Promise<string> {
  const failKey = accountDeleteFailKey(accountId);
  const attempt = await deps.redis.incrementCounterWithTtl(
    failKey,
    ACCOUNT_DELETE_LOCK_WINDOW_SEC,
  );
  if (attempt > ACCOUNT_DELETE_MAX_FAILURES) {
    throw new HttpException(
      REAUTH_MESSAGES.tooManyAttempts,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return failKey;
}

async function verifyTotp(
  deps: DeletionReauthDeps,
  accountId: string,
  totpSecretEncrypted: string,
  input: DeleteAccountInput,
): Promise<void> {
  if (!input.totpCode) {
    throw new ForbiddenException(REAUTH_MESSAGES.totpRequired);
  }
  // Mesmo contador do desafio 2FA: a exclusão não vira um atalho para
  // adivinhar o código fora do limite do login.
  const failKey = await reserveMfaAttempt(deps.redis, accountId);
  const matchedStep = findMatchingTotpStep({
    secretBase32: deps.crypto.decryptString(totpSecretEncrypted),
    candidateCode: input.totpCode,
    safeEqualHex: (a, b) => deps.crypto.safeEqualHex(a, b),
    nowMs: deps.nowMs?.(),
  });
  const fresh =
    matchedStep !== null &&
    (await deps.redis.setStringNxEx(
      `totp_used:${accountId}:${matchedStep}`,
      TOTP_REPLAY_TTL_SEC,
      '1',
    ));
  if (!fresh) {
    throw new ForbiddenException(REAUTH_MESSAGES.totpInvalid);
  }
  await deps.redis.delKeys(failKey);
}

function assertRecentLogin(
  deps: DeletionReauthDeps,
  session: DeletionReauthSession | null,
): void {
  const authenticatedAtMs = session?.authenticatedAt
    ? Date.parse(session.authenticatedAt)
    : Number.NaN;
  const nowMs = deps.nowMs?.() ?? Date.now();
  if (
    Number.isNaN(authenticatedAtMs) ||
    nowMs - authenticatedAtMs > ACCOUNT_DELETE_RECENT_LOGIN_MS
  ) {
    throw new ForbiddenException(REAUTH_MESSAGES.loginAgain);
  }
}
