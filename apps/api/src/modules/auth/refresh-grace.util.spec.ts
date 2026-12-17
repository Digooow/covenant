import {
  type RefreshGraceEnvelope,
  isGraceEnvelopeForFamily,
  isGraceSessionForFamily,
  looksLikeRefreshToken,
  refreshGraceKey,
} from './refresh-grace.util';

const envelope: RefreshGraceEnvelope = {
  accountId: 'acc-1',
  familyId: 'fam-1',
  sessionSid: 'sid-1',
  refreshToken: 'refresh-1',
};

describe('refresh-grace.util', () => {
  it('monta a chave Redis da janela de graça pelo hash do token', () => {
    expect(refreshGraceKey('abc')).toBe('refresh_grace:abc');
  });

  it('só considera renovável um refresh token com tamanho mínimo', () => {
    expect(looksLikeRefreshToken(undefined)).toBe(false);
    expect(looksLikeRefreshToken('curto')).toBe(false);
    expect(looksLikeRefreshToken('x'.repeat(20))).toBe(true);
  });

  it('aceita o envelope apenas para a mesma conta e família, com sessão e token', () => {
    expect(isGraceEnvelopeForFamily(envelope, 'acc-1', 'fam-1')).toBe(true);
    expect(isGraceEnvelopeForFamily(envelope, 'acc-2', 'fam-1')).toBe(false);
    expect(isGraceEnvelopeForFamily(envelope, 'acc-1', 'fam-2')).toBe(false);
    expect(
      isGraceEnvelopeForFamily(
        { ...envelope, sessionSid: '' },
        'acc-1',
        'fam-1',
      ),
    ).toBe(false);
    expect(
      isGraceEnvelopeForFamily(
        { ...envelope, refreshToken: '' },
        'acc-1',
        'fam-1',
      ),
    ).toBe(false);
  });

  it('aceita a sessão de graça apenas se ainda ativa na mesma conta e família', () => {
    const session = { accountId: 'acc-1', familyId: 'fam-1' };
    expect(isGraceSessionForFamily(session, 'acc-1', 'fam-1')).toBe(true);
    expect(isGraceSessionForFamily(null, 'acc-1', 'fam-1')).toBe(false);
    expect(isGraceSessionForFamily(session, 'acc-1', 'fam-2')).toBe(false);
  });
});
