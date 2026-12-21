import { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';
import { CryptoService } from './crypto.service';

function makeCrypto(encryptionKey: string): CryptoService {
  const config = {
    get: jest.fn((key: keyof ApiEnvConfig) =>
      key === 'APP_ENCRYPTION_KEY' ? encryptionKey : '',
    ),
  } as unknown as ConfigService<ApiEnvConfig, true>;
  return new CryptoService(config);
}

describe('CryptoService', () => {
  const keyA =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const keyB =
    'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

  it('encrypts and decrypts AES-256-GCM envelopes and rejects tampering', () => {
    const crypto = makeCrypto(keyA);
    const token = crypto.encryptJson({ role: 'PLAYER', count: 2 });
    expect(crypto.decryptJson<{ role: string; count: number }>(token)).toEqual({
      role: 'PLAYER',
      count: 2,
    });
    expect(() => crypto.decryptString(`${token}tampered`)).toThrow();

    const [, tagB64, ctB64] = token.slice(3).split('.');
    const badIv = Buffer.alloc(16, 1).toString('base64url');
    const shortTag = Buffer.alloc(8, 2).toString('base64url');
    expect(() =>
      crypto.decryptString(`v1:${badIv}.${tagB64}.${ctB64}`),
    ).toThrow(/dimensions/i);
    const ivB64 = token.slice(3).split('.')[0];
    expect(() =>
      crypto.decryptString(`v1:${ivB64}.${shortTag}.${ctB64}`),
    ).toThrow(/dimensions/i);
  });

  it('derives deterministic keyed HMAC-SHA256 digests rather than unkeyed hashes', () => {
    const cryptoA1 = makeCrypto(keyA);
    const cryptoA2 = makeCrypto(keyA);
    const cryptoB = makeCrypto(keyB);

    const digest1 = cryptoA1.sha256Hex('opaque-refresh-token');
    const digest2 = cryptoA2.sha256Hex('opaque-refresh-token');
    const digestOtherKey = cryptoB.sha256Hex('opaque-refresh-token');

    expect(digest1).toMatch(/^[0-9a-f]{64}$/);
    expect(digest1).toBe(digest2);
    expect(digest1).not.toBe(digestOtherKey);
    expect(cryptoA1.safeEqualHex(digest1, digest2)).toBe(true);
    expect(cryptoA1.safeEqualHex(digest1, digestOtherKey)).toBe(false);
    expect(cryptoA1.hmacSha256Hex('otp', '123456')).not.toBe(
      cryptoA1.hmacSha256Hex('mfa', '123456'),
    );
  });
});
