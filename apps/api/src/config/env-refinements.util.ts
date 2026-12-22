import { z } from 'zod';

export function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim();
  let end = trimmed.length;
  while (end > 0 && trimmed[end - 1] === '/') {
    end -= 1;
  }
  return trimmed.slice(0, end);
}

export function parseOriginList(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => normalizeOrigin(entry))
    .filter(Boolean);
}

export function validateCorsOrigins(
  rawOrigins: string,
  ctx: z.RefinementCtx,
): void {
  const origins = parseOriginList(rawOrigins);
  if (origins.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['CORS_ORIGINS'],
      message: 'CORS_ORIGINS deve conter ao menos uma origem http(s) válida.',
    });
    return;
  }
  for (const origin of origins) {
    try {
      const parsed = new URL(origin);
      if (
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        parsed.origin !== origin
      ) {
        throw new Error('invalid origin');
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: `CORS_ORIGINS contém origem inválida: ${origin}`,
      });
    }
  }
}

export function validateS3Env(
  env: {
    readonly S3_ENABLED: boolean;
    readonly S3_ENDPOINT: string;
    readonly MINIO_ROOT_USER: string;
    readonly MINIO_ROOT_PASSWORD: string;
  },
  ctx: z.RefinementCtx,
): void {
  if (!env.S3_ENABLED) {
    return;
  }

  if (!z.url().safeParse(env.S3_ENDPOINT).success) {
    ctx.addIssue({
      code: 'custom',
      path: ['S3_ENDPOINT'],
      message: 'S3_ENDPOINT válido é obrigatório quando S3_ENABLED=true.',
    });
  }
  if (env.MINIO_ROOT_USER.trim().length < 3) {
    ctx.addIssue({
      code: 'custom',
      path: ['MINIO_ROOT_USER'],
      message: 'MINIO_ROOT_USER é obrigatório quando S3_ENABLED=true.',
    });
  }
  if (env.MINIO_ROOT_PASSWORD.trim().length < 8) {
    ctx.addIssue({
      code: 'custom',
      path: ['MINIO_ROOT_PASSWORD'],
      message:
        'MINIO_ROOT_PASSWORD (>= 8 caracteres) é obrigatória quando S3_ENABLED=true.',
    });
  }
}

export function validateUnpooledDatabaseUrl(
  rawUrl: string,
  ctx: z.RefinementCtx,
): void {
  const unpooledUrl = rawUrl.trim();
  if (unpooledUrl.length === 0) {
    return;
  }

  const hasPostgresScheme =
    unpooledUrl.startsWith('postgresql://') ||
    unpooledUrl.startsWith('postgres://');
  if (!z.url().safeParse(unpooledUrl).success || !hasPostgresScheme) {
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_URL_UNPOOLED'],
      message:
        'DATABASE_URL_UNPOOLED deve iniciar com postgresql:// ou postgres:// quando definida.',
    });
  }
}

/** Textos de exemplo que nunca podem virar a chave real de produção. */
const PLACEHOLDER_KEY_PATTERN =
  /TROQUE|CHANGE[_-]?ME|PLACEHOLDER|EXEMPLO|EXAMPLE/i;
/** Abaixo disso a chave é previsível demais (ex.: "aaaa…", "1234…"). */
const MIN_DISTINCT_KEY_CHARS = 16;

/**
 * Em produção, recusa a chave copiada do `.env.example` ou de baixa entropia:
 * ela alimenta o HKDF do CryptoService (AES/HMAC de OTP, TOTP e outbox).
 * Não exige hex, para não derrubar uma chave válida em outro formato.
 */
export function validateEncryptionKey(
  env: { readonly NODE_ENV: string; readonly APP_ENCRYPTION_KEY: string },
  ctx: z.RefinementCtx,
): void {
  if (env.NODE_ENV !== 'production') return;
  const key = env.APP_ENCRYPTION_KEY;
  if (
    PLACEHOLDER_KEY_PATTERN.test(key) ||
    new Set(key).size < MIN_DISTINCT_KEY_CHARS
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['APP_ENCRYPTION_KEY'],
      message:
        'APP_ENCRYPTION_KEY de produção não pode ser o texto de exemplo nem ter pouca variedade de caracteres.',
    });
  }
}

function isLoopbackHost(rawHost: string): boolean {
  const host = rawHost
    .trim()
    .toLowerCase()
    .replaceAll('[', '')
    .replaceAll(']', '');
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host.startsWith('127.') ||
    host === '::1' ||
    host === '0.0.0.0'
  );
}

function isPublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && !isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

function validateProductionCors(
  rawOrigins: string,
  ctx: z.RefinementCtx,
): void {
  for (const origin of parseOriginList(rawOrigins)) {
    if (!isPublicHttpsUrl(origin)) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message:
          'CORS_ORIGINS em produção deve conter apenas origens https:// públicas (sem localhost/loopback).',
      });
      return;
    }
  }
}

function validateProductionMail(
  env: {
    readonly MAIL_TRANSPORT: 'smtp' | 'resend';
    readonly MAIL_FROM: string;
    readonly SMTP_HOST: string;
  },
  ctx: z.RefinementCtx,
): void {
  if (/\.local\b/i.test(env.MAIL_FROM)) {
    ctx.addIssue({
      code: 'custom',
      path: ['MAIL_FROM'],
      message: 'MAIL_FROM em produção não pode usar domínio .local.',
    });
  }
  if (env.MAIL_TRANSPORT === 'smtp' && isLoopbackHost(env.SMTP_HOST)) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_HOST'],
      message:
        'SMTP_HOST em produção não pode apontar para localhost/loopback.',
    });
  }
}

/**
 * Em produção, impede subir a API com defaults locais (`localhost`, `127.0.0.1`,
 * `http://` ou `.local`) em variáveis críticas de borda, OAuth, Passkeys e e-mail.
 */
export function validateProductionEndpoints(
  env: {
    readonly NODE_ENV: string;
    readonly CORS_ORIGINS: string;
    readonly MAIL_TRANSPORT: 'smtp' | 'resend';
    readonly MAIL_FROM: string;
    readonly SMTP_HOST: string;
    readonly GOOGLE_CLIENT_ID: string;
    readonly GOOGLE_CLIENT_SECRET: string;
    readonly GOOGLE_REDIRECT_URI: string;
    readonly WEBAUTHN_RP_ID: string;
    readonly WEBAUTHN_ORIGIN: string;
  },
  ctx: z.RefinementCtx,
): void {
  if (env.NODE_ENV !== 'production') return;

  validateProductionCors(env.CORS_ORIGINS, ctx);
  validateProductionMail(env, ctx);

  const googleConfigured =
    env.GOOGLE_CLIENT_ID.trim().length > 0 ||
    env.GOOGLE_CLIENT_SECRET.trim().length > 0;
  if (googleConfigured && !isPublicHttpsUrl(env.GOOGLE_REDIRECT_URI)) {
    ctx.addIssue({
      code: 'custom',
      path: ['GOOGLE_REDIRECT_URI'],
      message:
        'GOOGLE_REDIRECT_URI em produção deve usar https:// público quando Google OAuth está ativo.',
    });
  }
  if (isLoopbackHost(env.WEBAUTHN_RP_ID)) {
    ctx.addIssue({
      code: 'custom',
      path: ['WEBAUTHN_RP_ID'],
      message:
        'WEBAUTHN_RP_ID em produção não pode usar localhost/127.0.0.1/loopback.',
    });
  }
  if (!isPublicHttpsUrl(env.WEBAUTHN_ORIGIN)) {
    ctx.addIssue({
      code: 'custom',
      path: ['WEBAUTHN_ORIGIN'],
      message:
        'WEBAUTHN_ORIGIN em produção deve usar https:// público (sem localhost/loopback).',
    });
  }
}
