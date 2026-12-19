import { createSign, generateKeyPairSync } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { RedisService } from '../../infra/redis.service';
import {
  type GoogleJwkEntry,
  GoogleOidcVerifier,
  verifyGoogleIdTokenSignature,
} from './google-oidc.verifier';

const AUDIENCE = 'google-client-123';
const NONCE = 'nonce-abc';

function createSigningKey(kid: string): {
  readonly jwk: GoogleJwkEntry;
  readonly privateKeyPem: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const exported = publicKey.export({ format: 'jwk' }) as {
    n: string;
    e: string;
  };
  return {
    jwk: { kid, kty: 'RSA', alg: 'RS256', n: exported.n, e: exported.e },
    privateKeyPem: privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }) as string,
  };
}

function signIdToken(
  kid: string,
  privateKeyPem: string,
  nonce = NONCE,
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString(
    'base64url',
  );
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: AUDIENCE,
      sub: 'google-sub-1',
      email: 'elena@example.com',
      email_verified: true,
      nonce,
      exp: Math.floor(Date.now() / 1000) + 600,
    }),
  ).toString('base64url');
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  return `${header}.${payload}.${signer.sign(privateKeyPem).toString('base64url')}`;
}

function createRedis(cached: unknown): {
  readonly redis: RedisService;
  readonly setJsonEx: jest.Mock;
} {
  const setJsonEx = jest.fn().mockResolvedValue(undefined);
  const redis = {
    getJson: jest.fn().mockResolvedValue(cached),
    setJsonEx,
  } as unknown as RedisService;
  return { redis, setJsonEx };
}

describe('GoogleOidcVerifier', () => {
  const current = createSigningKey('key-current');
  const rotated = createSigningKey('key-rotated');

  it('verifies with the cached keys without fetching new ones', async () => {
    const { redis, setJsonEx } = createRedis({ keys: [current.jwk] });
    const fetchJwks = jest.fn();
    const verifier = new GoogleOidcVerifier(redis);

    const claims = await verifier.verifyTokenWithJwksCache({
      idToken: signIdToken('key-current', current.privateKeyPem),
      expectedAudience: AUDIENCE,
      expectedNonce: NONCE,
      fetchJwks,
    });

    expect(claims.sub).toBe('google-sub-1');
    expect(fetchJwks).not.toHaveBeenCalled();
    expect(setJsonEx).not.toHaveBeenCalled();
  });

  it('logs the cache miss and retries with fresh keys after a rotation', async () => {
    const { redis, setJsonEx } = createRedis({ keys: [current.jwk] });
    const fetchJwks = jest.fn().mockResolvedValue([rotated.jwk]);
    const logger = { debug: jest.fn() };
    const verifier = new GoogleOidcVerifier(
      redis,
      logger as unknown as StructuredLoggerService,
    );

    const claims = await verifier.verifyTokenWithJwksCache({
      idToken: signIdToken('key-rotated', rotated.privateKeyPem),
      expectedAudience: AUDIENCE,
      expectedNonce: NONCE,
      fetchJwks,
    });

    expect(claims.email).toBe('elena@example.com');
    expect(fetchJwks).toHaveBeenCalledTimes(1);
    expect(setJsonEx).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Number),
      { keys: [rotated.jwk] },
    );
    const [entry, context] = logger.debug.mock.calls[0] as [
      { reason: string },
      string,
    ];
    expect(entry.reason).toContain('Chave pública JWK');
    expect(context).toBe('GoogleOidcVerifier');
  });

  it('rejects a known-key token with a wrong nonce without fetching the JWKS again', async () => {
    const { redis, setJsonEx } = createRedis({ keys: [current.jwk] });
    const fetchJwks = jest.fn().mockResolvedValue([current.jwk]);
    const verifier = new GoogleOidcVerifier(redis);

    await expect(
      verifier.verifyTokenWithJwksCache({
        idToken: signIdToken('key-current', current.privateKeyPem, 'outro'),
        expectedAudience: AUDIENCE,
        expectedNonce: NONCE,
        fetchJwks,
      }),
    ).rejects.toThrow('Nonce OIDC divergente.');
    expect(fetchJwks).not.toHaveBeenCalled();
    expect(setJsonEx).not.toHaveBeenCalled();
  });

  it('rejects a bad signature from a known key without fetching the JWKS again', async () => {
    const { redis } = createRedis({ keys: [current.jwk] });
    const fetchJwks = jest.fn().mockResolvedValue([current.jwk]);
    const verifier = new GoogleOidcVerifier(redis);

    await expect(
      verifier.verifyTokenWithJwksCache({
        idToken: signIdToken('key-current', rotated.privateKeyPem),
        expectedAudience: AUDIENCE,
        expectedNonce: NONCE,
        fetchJwks,
      }),
    ).rejects.toThrow('Assinatura OIDC do Google inválida.');
    expect(fetchJwks).not.toHaveBeenCalled();
  });

  it('keeps the decode error as the cause of a malformed token rejection', () => {
    let thrown: unknown;
    try {
      verifyGoogleIdTokenSignature({
        idToken: 'not-base64.%%%.sig',
        keys: [current.jwk],
        expectedAudience: AUDIENCE,
        expectedNonce: NONCE,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(UnauthorizedException);
    expect((thrown as Error).cause).toBeDefined();
  });
});
