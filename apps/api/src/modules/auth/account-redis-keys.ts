/**
 * Chaves Redis de uma conta que vivem fora das sessões, num lugar só: o serviço
 * que grava e a exclusão LGPD que apaga usam a mesma função.
 */
export function totpSetupKey(accountId: string): string {
  return `totp_setup:${accountId}`;
}

export function webauthnRegistrationKey(accountId: string): string {
  return `webauthn_reg:${accountId}`;
}

export function mfaFailKey(accountId: string): string {
  return `mfa_fail:${accountId}`;
}

export function accountDeleteFailKey(accountId: string): string {
  return `account_delete_fail:${accountId}`;
}
