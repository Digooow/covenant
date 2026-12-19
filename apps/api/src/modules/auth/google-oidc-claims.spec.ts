import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { RedisService } from '../../infra/redis.service';
import {
  type GoogleJwkEntry,
  GoogleJwksResponseSchema,
  GoogleOidcVerifier,
  verifyGoogleIdTokenSignature,
} from './google-oidc.verifier';

const AUDIENCE = 'client-xyz.apps.googleusercontent.com';
const NONCE = 'nonce-123';
const NOW_SEC = 1_800_000_000;
const KID = 'kid-a';

const keyPair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeyPair = generateKeyPairSync('rsa', { modulusLength: 2048 });

function toJwk(publicKey: KeyObject, kid: string): GoogleJwkEntry {
  const { n, e } = publicKey.export({ format: 'jwk' });
  return { kid, kty: 'RSA', n: String(n), e: String(e) };
}

const JWK = toJwk(keyPair.publicKey, KID);

function baseClaims(): Record<string, unknown> {
  return {
    iss: 'accounts.google.com',
    aud: AUDIENCE,
    sub: '1098',
    email: '  Mara@Example.COM ',
    email_verified: true,
    nonce: NONCE,
    exp: NOW_SEC + 300,
    name: 'Mara',
  };
}

function encodeSegment(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function buildToken(options?: {
  readonly header?: Record<string, unknown>;
  readonly claims?: Record<string, unknown>;
  readonly privateKey?: KeyObject;
}): string {
  const signingInput = [
    encodeSegment(options?.header ?? { alg: 'RS256', kid: KID }),
    encodeSegment({ ...baseClaims(), ...options?.claims }),
  ].join('.');
  const signature = sign(
    'RSA-SHA256',
    Buffer.from(signingInput),
    options?.privateKey ?? keyPair.privateKey,
  );
  return `${signingInput}.${signature.toString('base64url')}`;
}

function verify(idToken: string, keys: readonly GoogleJwkEntry[] = [JWK]) {
  return verifyGoogleIdTokenSignature({
    idToken,
    keys,
    expectedAudience: AUDIENCE,
    expectedNonce: NONCE,
    nowSec: NOW_SEC,
  });
}

function rejectionMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(UnauthorizedException);
    return (error as Error).message;
  }
  throw new Error('Era esperada uma rejeição do token.');
}

describe('verifyGoogleIdTokenSignature — formato e assinatura', () => {
  it('aceita um token válido e normaliza o e-mail', () => {
    const claims = verify(buildToken());

    expect(claims).toMatchObject({
      sub: '1098',
      email: 'mara@example.com',
      email_verified: true,
      name: 'Mara',
    });
  });

  it.each([
    ['dois segmentos', 'a.b', 'malformado'],
    ['quatro segmentos', 'a.b.c.d', 'malformado'],
    ['segmento vazio', 'a..c', 'Segmentos ausentes'],
  ])('rejeita token com %s', (_label, idToken, expected) => {
    expect(rejectionMessage(() => verify(idToken))).toContain(expected);
  });

  it('rejeita cabeçalho com algoritmo diferente de RS256', () => {
    const idToken = buildToken({ header: { alg: 'HS256', kid: KID } });

    expect(rejectionMessage(() => verify(idToken))).toContain('não-RS256');
  });

  it('rejeita o algoritmo "none" mesmo sem assinatura', () => {
    const idToken = `${encodeSegment({ alg: 'none', kid: KID })}.${encodeSegment(baseClaims())}.x`;

    expect(rejectionMessage(() => verify(idToken))).toContain('não-RS256');
  });

  it('rejeita quando nenhuma chave JWK tem o kid do cabeçalho', () => {
    const idToken = buildToken({ header: { alg: 'RS256', kid: 'kid-b' } });

    expect(rejectionMessage(() => verify(idToken))).toContain('não encontrada');
  });

  it('rejeita assinatura feita com outra chave privada', () => {
    const idToken = buildToken({ privateKey: otherKeyPair.privateKey });

    expect(rejectionMessage(() => verify(idToken))).toContain(
      'Assinatura OIDC',
    );
  });

  it('rejeita claims alteradas depois da assinatura', () => {
    const [header, , signature] = buildToken().split('.');
    const forged = encodeSegment({ ...baseClaims(), sub: 'outro' });

    expect(
      rejectionMessage(() => verify(`${header}.${forged}.${signature}`)),
    ).toContain('Assinatura OIDC');
  });

  it('escolhe a chave pelo kid quando o JWKS traz várias', () => {
    const keys = [toJwk(otherKeyPair.publicKey, 'kid-z'), JWK];

    expect(verify(buildToken(), keys).sub).toBe('1098');
  });
});

describe('verifyGoogleIdTokenSignature — claims', () => {
  it.each([
    ['issuer desconhecido', { iss: 'https://evil.example.com' }],
    ['e-mail inválido', { email: 'sem-arroba' }],
    ['nonce vazio', { nonce: '' }],
    ['exp não inteiro', { exp: NOW_SEC + 0.5 }],
    ['sub ausente', { sub: undefined }],
  ])('rejeita %s como claims obrigatórias ausentes', (_label, claims) => {
    expect(rejectionMessage(() => verify(buildToken({ claims })))).toContain(
      'Claims obrigatórias',
    );
  });

  it('aceita o issuer com https', () => {
    const idToken = buildToken({
      claims: { iss: 'https://accounts.google.com' },
    });

    expect(verify(idToken).iss).toBe('https://accounts.google.com');
  });

  it('rejeita audience de outro cliente OAuth', () => {
    const idToken = buildToken({ claims: { aud: 'outro-cliente' } });

    expect(rejectionMessage(() => verify(idToken))).toContain('Audience');
  });

  it('tolera até 30 s de relógio adiantado e rejeita depois disso', () => {
    const insideSkew = buildToken({ claims: { exp: NOW_SEC - 29 } });
    const atLimit = buildToken({ claims: { exp: NOW_SEC - 30 } });

    expect(verify(insideSkew).sub).toBe('1098');
    expect(rejectionMessage(() => verify(atLimit))).toContain('expirado');
  });

  it('rejeita nonce diferente do esperado', () => {
    const idToken = buildToken({ claims: { nonce: 'replay' } });

    expect(rejectionMessage(() => verify(idToken))).toContain('Nonce');
  });

  it('rejeita conta Google com e-mail não verificado', () => {
    const idToken = buildToken({ claims: { email_verified: false } });

    expect(rejectionMessage(() => verify(idToken))).toContain('verificado');
  });

  it('usa o relógio do sistema quando nowSec não é informado', () => {
    const idToken = buildToken({
      claims: { exp: Math.floor(Date.now() / 1000) - 3600 },
    });

    expect(
      rejectionMessage(() =>
        verifyGoogleIdTokenSignature({
          idToken,
          keys: [JWK],
          expectedAudience: AUDIENCE,
          expectedNonce: NONCE,
        }),
      ),
    ).toContain('expirado');
  });
});

describe('GoogleOidcVerifier — cache do JWKS', () => {
  function createRedis(cached: unknown) {
    const getJson = jest.fn().mockResolvedValue(cached);
    const setJsonEx = jest.fn().mockResolvedValue(undefined);
    const redis = { getJson, setJsonEx } as unknown as RedisService;
    return { redis, getJson, setJsonEx };
  }

  function freshToken(claims?: Record<string, unknown>): string {
    return buildToken({
      claims: { exp: Math.floor(Date.now() / 1000) + 600, ...claims },
    });
  }

  it('busca e grava o JWKS por 1 h quando o cache está vazio', async () => {
    const { redis, setJsonEx } = createRedis(null);
    const fetchJwks = jest.fn().mockResolvedValue([JWK]);
    const verifier = new GoogleOidcVerifier(redis);

    const claims = await verifier.verifyTokenWithJwksCache({
      idToken: freshToken(),
      expectedAudience: AUDIENCE,
      expectedNonce: NONCE,
      fetchJwks,
    });

    expect(claims.sub).toBe('1098');
    expect(fetchJwks).toHaveBeenCalledTimes(1);
    expect(setJsonEx).toHaveBeenCalledWith('google:oidc:jwks:v3', 3600, {
      keys: [JWK],
    });
  });

  it('ignora um cache com formato inválido e busca de novo', async () => {
    const { redis } = createRedis({ keys: [{ kid: 'x', kty: 'EC' }] });
    const fetchJwks = jest.fn().mockResolvedValue([JWK]);
    const verifier = new GoogleOidcVerifier(redis);

    await verifier.verifyTokenWithJwksCache({
      idToken: freshToken(),
      expectedAudience: AUDIENCE,
      expectedNonce: NONCE,
      fetchJwks,
    });

    expect(fetchJwks).toHaveBeenCalledTimes(1);
  });

  it('propaga a rejeição quando nem as chaves novas validam o token', async () => {
    const { redis, setJsonEx } = createRedis({ keys: [JWK] });
    const fetchJwks = jest.fn().mockResolvedValue([JWK]);
    const verifier = new GoogleOidcVerifier(redis);

    await expect(
      verifier.verifyTokenWithJwksCache({
        idToken: freshToken({ nonce: 'outro' }),
        expectedAudience: AUDIENCE,
        expectedNonce: NONCE,
        fetchJwks,
      }),
    ).rejects.toThrow('Nonce OIDC divergente.');
    // Comportamento atual: qualquer rejeição (até de claims) força nova busca
    // do JWKS e regrava o cache. Ver a nota no PR.
    expect(fetchJwks).toHaveBeenCalledTimes(1);
    expect(setJsonEx).toHaveBeenCalledTimes(1);
  });

  it('propaga a falha da busca do JWKS sem gravar cache', async () => {
    const { redis, setJsonEx } = createRedis(null);
    const fetchJwks = jest.fn().mockRejectedValue(new Error('503'));
    const verifier = new GoogleOidcVerifier(redis);

    await expect(
      verifier.verifyTokenWithJwksCache({
        idToken: freshToken(),
        expectedAudience: AUDIENCE,
        expectedNonce: NONCE,
        fetchJwks,
      }),
    ).rejects.toThrow('503');
    expect(setJsonEx).not.toHaveBeenCalled();
  });

  it('expõe o schema do JWKS que valida o cache', () => {
    expect(GoogleJwksResponseSchema.safeParse({ keys: [JWK] }).success).toBe(
      true,
    );
    expect(GoogleJwksResponseSchema.safeParse({ keys: [{}] }).success).toBe(
      false,
    );
  });
});
