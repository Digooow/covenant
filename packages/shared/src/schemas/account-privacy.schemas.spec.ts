import { describe, expect, it } from 'vitest';
import { DeleteAccountSchema } from './account-privacy.schemas';

describe('DeleteAccountSchema', () => {
  it('exige o nome de jogador e aceita senha ou código TOTP opcionais', () => {
    expect(DeleteAccountSchema.safeParse({}).success).toBe(false);
    expect(DeleteAccountSchema.safeParse({ confirmUsername: '   ' }).success).toBe(false);
    expect(DeleteAccountSchema.safeParse({ confirmUsername: 'KaelNorte' }).success).toBe(true);
    expect(
      DeleteAccountSchema.safeParse({ confirmUsername: 'KaelNorte', password: 'Senha1234!' })
        .success,
    ).toBe(true);
    expect(
      DeleteAccountSchema.safeParse({ confirmUsername: 'KaelNorte', totpCode: '123456' }).success,
    ).toBe(true);
  });

  it('apara o nome digitado e recusa código TOTP fora do formato e campos extras', () => {
    const parsed = DeleteAccountSchema.parse({ confirmUsername: '  KaelNorte ' });
    expect(parsed.confirmUsername).toBe('KaelNorte');
    expect(
      DeleteAccountSchema.safeParse({ confirmUsername: 'KaelNorte', totpCode: '12ab56' }).success,
    ).toBe(false);
    expect(
      DeleteAccountSchema.safeParse({ confirmUsername: 'KaelNorte', password: '' }).success,
    ).toBe(false);
    expect(
      DeleteAccountSchema.safeParse({ confirmUsername: 'KaelNorte', accountId: 'x' }).success,
    ).toBe(false);
  });
});
