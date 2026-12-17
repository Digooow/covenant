import { isPasskeyCreationOptions } from './security-iam.models';

describe('isPasskeyCreationOptions', () => {
  const completeOptions = {
    challenge: 'abc',
    rp: { name: 'Covenant' },
    user: { id: 'u1', name: 'kael', displayName: 'Kael' },
    pubKeyCredParams: [],
  };

  it('accepts WebAuthn creation options with every required field', () => {
    expect(isPasskeyCreationOptions(completeOptions)).toBe(true);
  });

  it.each(['challenge', 'rp', 'user', 'pubKeyCredParams'])('rejects options without %s', (key) => {
    const partial: Record<string, unknown> = { ...completeOptions };
    delete partial[key];

    expect(isPasskeyCreationOptions(partial)).toBe(false);
  });

  it('rejects non-object values', () => {
    expect(isPasskeyCreationOptions(null)).toBe(false);
    expect(isPasskeyCreationOptions('challenge')).toBe(false);
  });
});
