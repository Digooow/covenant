import type { z } from 'zod';
import {
  validateEncryptionKey,
  validateS3Env,
  validateUnpooledDatabaseUrl,
} from './env-refinements.util';

function collectIssuePaths(
  run: (ctx: z.RefinementCtx) => void,
): (string | number)[] {
  const paths: (string | number)[] = [];
  const ctx = {
    addIssue: (issue: { path?: (string | number)[] }) => {
      paths.push(...(issue.path ?? []));
    },
  } as unknown as z.RefinementCtx;
  run(ctx);
  return paths;
}

const validS3 = {
  S3_ENABLED: true,
  S3_ENDPOINT: 'http://127.0.0.1:9000',
  MINIO_ROOT_USER: 'covenant',
  MINIO_ROOT_PASSWORD: 'super-secret',
};

describe('env-refinements.util', () => {
  it('ignora as variáveis de S3 quando S3_ENABLED=false', () => {
    expect(
      collectIssuePaths((ctx) =>
        validateS3Env({ ...validS3, S3_ENABLED: false, S3_ENDPOINT: '' }, ctx),
      ),
    ).toEqual([]);
  });

  it('exige endpoint, usuário e senha válidos quando S3_ENABLED=true', () => {
    expect(collectIssuePaths((ctx) => validateS3Env(validS3, ctx))).toEqual([]);
    expect(
      collectIssuePaths((ctx) =>
        validateS3Env(
          {
            S3_ENABLED: true,
            S3_ENDPOINT: 'nao-e-url',
            MINIO_ROOT_USER: 'ab',
            MINIO_ROOT_PASSWORD: 'curta',
          },
          ctx,
        ),
      ),
    ).toEqual(['S3_ENDPOINT', 'MINIO_ROOT_USER', 'MINIO_ROOT_PASSWORD']);
  });

  it('aceita DATABASE_URL_UNPOOLED vazia ou postgres e rejeita outros esquemas', () => {
    expect(
      collectIssuePaths((ctx) => validateUnpooledDatabaseUrl('  ', ctx)),
    ).toEqual([]);
    expect(
      collectIssuePaths((ctx) =>
        validateUnpooledDatabaseUrl('postgresql://db.local:5432/covenant', ctx),
      ),
    ).toEqual([]);
    expect(
      collectIssuePaths((ctx) =>
        validateUnpooledDatabaseUrl('mysql://db.local:3306/covenant', ctx),
      ),
    ).toEqual(['DATABASE_URL_UNPOOLED']);
  });
});

describe('validateEncryptionKey', () => {
  const strongKey =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('recusa em produção a chave de exemplo e chaves de pouca variedade', () => {
    expect(
      collectIssuePaths((ctx) =>
        validateEncryptionKey(
          {
            NODE_ENV: 'production',
            APP_ENCRYPTION_KEY:
              'TROQUE_CHAVE_AES_256_COM_NO_MINIMO_64_HEX_OU_32_CHARS',
          },
          ctx,
        ),
      ),
    ).toEqual(['APP_ENCRYPTION_KEY']);
    expect(
      collectIssuePaths((ctx) =>
        validateEncryptionKey(
          { NODE_ENV: 'production', APP_ENCRYPTION_KEY: 'a'.repeat(64) },
          ctx,
        ),
      ),
    ).toEqual(['APP_ENCRYPTION_KEY']);
  });

  it('aceita uma chave forte em produção e não mexe fora de produção', () => {
    expect(
      collectIssuePaths((ctx) =>
        validateEncryptionKey(
          { NODE_ENV: 'production', APP_ENCRYPTION_KEY: strongKey },
          ctx,
        ),
      ),
    ).toEqual([]);
    expect(
      collectIssuePaths((ctx) =>
        validateEncryptionKey(
          { NODE_ENV: 'development', APP_ENCRYPTION_KEY: 'a'.repeat(64) },
          ctx,
        ),
      ),
    ).toEqual([]);
  });
});
