import { z } from 'zod';

const BooleanFalseDefaultSchema = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const BooleanTrueDefaultSchema = z
  .enum(['true', 'false'])
  .default('true')
  .transform((value) => value === 'true');

function validateS3Env(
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

function validateUnpooledDatabaseUrl(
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

function validateSentryDsn(rawDsn: string, ctx: z.RefinementCtx): void {
  const dsn = rawDsn.trim();
  if (dsn.length === 0) {
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(dsn);
  } catch {
    ctx.addIssue({
      code: 'custom',
      path: ['SENTRY_DSN'],
      message: 'SENTRY_DSN deve ser uma URL https:// válida.',
    });
    return;
  }

  const projectId = parsed.pathname.replace(/^\/+/, '');
  const isValidProject = /^\d+$/.test(projectId);
  const isHttps = parsed.protocol === 'https:';
  const hasPublicKey = parsed.username.trim().length > 0;
  if (!isHttps || !hasPublicKey || !isValidProject) {
    ctx.addIssue({
      code: 'custom',
      path: ['SENTRY_DSN'],
      message:
        'SENTRY_DSN deve seguir o formato https://<publicKey>@<host>/<projectId>.',
    });
  }
}

const ApiEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    CORS_ORIGINS: z
      .string()
      .min(1)
      .default('http://localhost:4200,http://127.0.0.1:4200'),
    APP_ENCRYPTION_KEY: z.string().min(32),
    SESSION_TTL_SEC: z.coerce.number().int().min(60).max(86400).default(900),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    OTP_TTL_SEC: z.coerce.number().int().min(60).max(1800).default(600),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
    COOKIE_SECURE: BooleanFalseDefaultSchema,
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().optional().default(''),
    MAIL_TRANSPORT: z.enum(['smtp', 'resend']).default('smtp'),
    MAIL_FROM: z.string().min(3).default('Covenant <no-reply@covenant.local>'),
    SMTP_HOST: z.string().min(1).default('127.0.0.1'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    SMTP_SECURE: BooleanFalseDefaultSchema,
    SMTP_USER: z.string().optional().default(''),
    SMTP_PASS: z.string().optional().default(''),
    RESEND_API_KEY: z.string().optional().default(''),
    GOOGLE_CLIENT_ID: z.string().optional().default(''),
    GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
    GOOGLE_REDIRECT_URI: z
      .string()
      .optional()
      .default('http://127.0.0.1:4200/api/v1/auth/google/callback'),
    WEBAUTHN_RP_NAME: z.string().min(1).default('Covenant'),
    WEBAUTHN_RP_ID: z.string().min(1).default('127.0.0.1'),
    WEBAUTHN_ORIGIN: z.string().min(1).default('http://127.0.0.1:4200'),
    DATABASE_URL: z
      .url()
      .refine(
        (value) =>
          value.startsWith('postgresql://') || value.startsWith('postgres://'),
        'DATABASE_URL deve iniciar com postgresql:// ou postgres://.',
      ),
    DATABASE_URL_UNPOOLED: z.string().optional().default(''),
    REDIS_URL: z
      .url()
      .refine(
        (value) =>
          value.startsWith('redis://') || value.startsWith('rediss://'),
        'REDIS_URL deve iniciar com redis:// ou rediss://.',
      ),
    KAFKA_BROKERS: z.string().min(1),
    KAFKA_SSL: BooleanFalseDefaultSchema,
    KAFKA_SSL_CA_PEM: z.string().optional().default(''),
    KAFKA_SSL_CERT_PEM: z.string().optional().default(''),
    KAFKA_SSL_KEY_PEM: z.string().optional().default(''),
    KAFKA_SASL_MECHANISM: z
      .enum(['', 'plain', 'scram-sha-256', 'scram-sha-512'])
      .optional()
      .default(''),
    KAFKA_SASL_USERNAME: z.string().optional().default(''),
    KAFKA_SASL_PASSWORD: z.string().optional().default(''),
    KAFKA_CONNECT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(30000)
      .default(10000),
    KAFKA_REPLICATION_FACTOR: z.coerce.number().int().min(1).max(3).default(1),
    KAFKA_AUTO_CREATE_TOPICS: BooleanTrueDefaultSchema,
    S3_ENABLED: BooleanTrueDefaultSchema,
    S3_ENDPOINT: z.string().optional().default(''),
    MINIO_ROOT_USER: z.string().optional().default(''),
    MINIO_ROOT_PASSWORD: z.string().optional().default(''),
    S3_BUCKET_ASSETS: z.string().min(1).default('covenant-assets'),
    S3_BUCKET_SAVES: z.string().min(1).default('covenant-saves'),
    OTEL_ENABLED: BooleanFalseDefaultSchema,
    OTEL_SERVICE_NAME: z.string().min(1).default('covenant-api'),
    OTEL_SERVICE_VERSION: z.string().min(1).default('0.1.0'),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional().default(''),
    SENTRY_DSN: z.string().optional().default(''),
    SENTRY_ENVIRONMENT: z.string().min(1).default('development'),
    SENTRY_RELEASE: z.string().min(1).default('covenant@0.1.0'),
    AI_PROVIDER_MODE: z
      .enum(['auto', 'gemini', 'deterministic'])
      .default('auto'),
    GEMINI_API_KEY: z.string().optional().default(''),
    GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
    AI_MAX_OUTPUT_TOKENS: z.coerce
      .number()
      .int()
      .min(128)
      .max(8192)
      .default(2048),
    AI_DAILY_TOKEN_BUDGET: z.coerce
      .number()
      .int()
      .min(1000)
      .max(5_000_000)
      .default(120_000),
    AI_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(120_000)
      .default(25_000),
    MCP_TOOL_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(120_000)
      .default(30_000),
    RAG_ENABLED: BooleanTrueDefaultSchema,
    RAG_TOP_K: z.coerce.number().int().min(1).max(12).default(5),
    LANGGRAPH_CHECKPOINTER: z
      .enum(['auto', 'postgres', 'memory'])
      .default('auto'),
    MCP_TRANSPORT_MODE: z.enum(['in-memory', 'stdio']).default('in-memory'),
  })
  .superRefine((env, ctx) => {
    if (
      env.MAIL_TRANSPORT === 'resend' &&
      env.RESEND_API_KEY.trim().length < 8
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY é obrigatória quando MAIL_TRANSPORT=resend.',
      });
    }

    if (env.COOKIE_SAMESITE === 'none' && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message:
          'COOKIE_SECURE=true é obrigatório quando COOKIE_SAMESITE=none.',
      });
    }

    validateS3Env(env, ctx);

    if (
      env.KAFKA_SASL_MECHANISM.length > 0 &&
      (env.KAFKA_SASL_USERNAME.trim().length === 0 ||
        env.KAFKA_SASL_PASSWORD.trim().length === 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['KAFKA_SASL_USERNAME'],
        message:
          'KAFKA_SASL_USERNAME e KAFKA_SASL_PASSWORD são obrigatórios quando KAFKA_SASL_MECHANISM está definido.',
      });
    }

    validateUnpooledDatabaseUrl(env.DATABASE_URL_UNPOOLED, ctx);

    const otlpEndpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT.trim();
    if (
      otlpEndpoint.length > 0 &&
      (!z.url().safeParse(otlpEndpoint).success ||
        (!otlpEndpoint.startsWith('http://') &&
          !otlpEndpoint.startsWith('https://')))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
        message:
          'OTEL_EXPORTER_OTLP_ENDPOINT deve ser uma URL http:// ou https:// válida.',
      });
    }

    validateSentryDsn(env.SENTRY_DSN, ctx);

    if (
      env.AI_PROVIDER_MODE === 'gemini' &&
      env.GEMINI_API_KEY.trim().length < 16
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY é obrigatória quando AI_PROVIDER_MODE=gemini.',
      });
    }
  });

export type ApiEnvConfig = z.infer<typeof ApiEnvSchema>;

export function validateApiEnv(rawEnv: Record<string, unknown>): ApiEnvConfig {
  const normalizedEnv =
    !rawEnv['API_PORT'] && rawEnv['PORT']
      ? { ...rawEnv, API_PORT: rawEnv['PORT'] }
      : rawEnv;

  const parsed = ApiEnvSchema.safeParse(normalizedEnv);
  if (!parsed.success) {
    const failedKeys = parsed.error.issues
      .map((issue) => issue.path.join('.') || 'env')
      .join(', ');
    throw new Error(
      `Invalid or missing API environment variables: ${failedKeys}`,
    );
  }
  return parsed.data;
}
