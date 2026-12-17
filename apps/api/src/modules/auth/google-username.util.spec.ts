import {
  GOOGLE_USERNAME_FALLBACK_PREFIX,
  pickGoogleUsernamePrefix,
} from './google-username.util';

describe('google-username.util', () => {
  it('prefers the normalized Google display name', () => {
    expect(
      pickGoogleUsernamePrefix({
        name: '  João Ávila  ',
        email: 'outro@exemplo.com',
      }),
    ).toBe('Joao_Avila');
  });

  it('falls back to the email local part when the name is unusable', () => {
    expect(
      pickGoogleUsernamePrefix({
        name: '🙂🙂',
        email: 'maria.silva@exemplo.com',
      }),
    ).toBe('maria_silva');
  });

  it('uses the default prefix when neither name nor email is usable', () => {
    expect(pickGoogleUsernamePrefix({ email: '__@exemplo.com' })).toBe(
      GOOGLE_USERNAME_FALLBACK_PREFIX,
    );
  });

  it('caps the prefix length at 18 characters', () => {
    expect(
      pickGoogleUsernamePrefix({
        name: 'Nome Extremamente Comprido Demais',
        email: 'x@exemplo.com',
      }),
    ).toHaveLength(18);
  });
});
