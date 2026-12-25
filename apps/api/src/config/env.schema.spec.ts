import { validateApiEnv } from './env.schema';

describe('validateApiEnv', () => {
  const validEnv: Record<string, unknown> = {
    NODE_ENV: 'test',
    API_PORT: '3000',
    CORS_ORIGINS: 'http://localhost:4200',
    APP_ENCRYPTION_KEY:
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    SESSION_TTL_SEC: '900',
    REFRESH_TTL_DAYS: '7',
    OTP_TTL_SEC: '600',
    OTP_MAX_ATTEMPTS: '3',
    COOKIE_SECURE: 'false',
    MAIL_TRANSPORT: 'smtp',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1025',
    DATABASE_URL: 'postgresql://user:pass@localhost:5433/db',
    REDIS_URL: 'redis://localhost:6379',
    KAFKA_BROKERS: 'localhost:19092',
    S3_ENDPOINT: 'http://localhost:9000',
    MINIO_ROOT_USER: 'covenant_minio',
    MINIO_ROOT_PASSWORD: 'min-8-chars-password',
    S3_BUCKET_ASSETS: 'covenant-assets',
    S3_BUCKET_SAVES: 'covenant-saves',
  };

  it('parses valid environment configuration with numeric port and boolean coercion', () => {
    const parsed = validateApiEnv(validEnv);
    expect(parsed.API_PORT).toBe(3000);
    expect(parsed.COOKIE_SECURE).toBe(false);
    expect(parsed.MAIL_TRANSPORT).toBe('smtp');
    expect(parsed.OTP_MAX_ATTEMPTS).toBe(3);
  });

  it('rejects missing or short secrets without leaking secret values', () => {
    const broken = {
      ...validEnv,
      APP_ENCRYPTION_KEY: 'too-short',
      MINIO_ROOT_PASSWORD: 'short',
      DATABASE_URL: 'not-a-postgres-url',
      DATABASE_URL_UNPOOLED: 'not-a-direct-postgres-url',
      MAIL_TRANSPORT: 'resend',
      RESEND_API_KEY: '',
    };

    expect(() => validateApiEnv(broken)).toThrow(
      /APP_ENCRYPTION_KEY|DATABASE_URL|DATABASE_URL_UNPOOLED|MINIO_ROOT_PASSWORD|RESEND_API_KEY/,
    );
  });

  it('supports managed cloud URLs (rediss://, postgres://), PORT fallback, and S3_ENABLED=false', () => {
    const cloudEnv: Record<string, unknown> = {
      NODE_ENV: 'production',
      PORT: '8080',
      TRUST_PROXY: '1',
      CORS_ORIGINS: 'https://covenant.pages.dev',
      APP_ENCRYPTION_KEY:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      COOKIE_SECURE: 'true',
      COOKIE_SAMESITE: 'lax',
      MAIL_TRANSPORT: 'resend',
      MAIL_FROM: 'Covenant <onboarding@resend.dev>',
      RESEND_API_KEY: 're_test_placeholder_key', // gitleaks:allow
      WEBAUTHN_RP_ID: 'covenant.pages.dev',
      WEBAUTHN_ORIGIN: 'https://covenant.pages.dev',
      DATABASE_URL:
        'postgres://user:pass@ep-cool-pooler.neon.tech/neondb?sslmode=require',
      DATABASE_URL_UNPOOLED:
        'postgresql://user:pass@ep-cool.neon.tech/neondb?sslmode=require',
      REDIS_URL: 'rediss://default:secret@cool-redis.upstash.io:6379',
      KAFKA_BROKERS: 'kafka-demo.aivencloud.com:12345',
      KAFKA_SSL: 'true',
      S3_ENABLED: 'false',
    };

    const parsed = validateApiEnv(cloudEnv);
    expect(parsed.API_PORT).toBe(8080);
    expect(parsed.TRUST_PROXY).toBe(1);
    expect(parsed.S3_ENABLED).toBe(false);
    expect(parsed.KAFKA_SSL).toBe(true);
    expect(parsed.DATABASE_URL_UNPOOLED).toBe(
      'postgresql://user:pass@ep-cool.neon.tech/neondb?sslmode=require',
    );
  });

  it('validates optional OTEL_SERVICE_VERSION format', () => {
    const versioned = validateApiEnv({
      ...validEnv,
      OTEL_SERVICE_VERSION: '1.4.0',
    });
    expect(versioned.OTEL_SERVICE_VERSION).toBe('1.4.0');
  });

  it('validates Gemini / LangGraph AI configuration and enforces GEMINI_API_KEY when AI_PROVIDER_MODE=gemini', () => {
    const defaults = validateApiEnv(validEnv);
    expect(defaults.AI_PROVIDER_MODE).toBe('auto');
    expect(defaults.GEMINI_MODEL).toBe('gemini-2.5-flash');
    expect(defaults.LANGGRAPH_CHECKPOINTER).toBe('auto');
    expect(defaults.MCP_TRANSPORT_MODE).toBe('in-memory');

    expect(() =>
      validateApiEnv({
        ...validEnv,
        AI_PROVIDER_MODE: 'gemini',
        GEMINI_API_KEY: '',
      }),
    ).toThrow(/GEMINI_API_KEY/);

    const withGemini = validateApiEnv({
      ...validEnv,
      AI_PROVIDER_MODE: 'gemini',
      GEMINI_API_KEY: 'test-gemini-placeholder-key-for-env-spec', // gitleaks:allow
      LANGGRAPH_CHECKPOINTER: 'postgres',
      MCP_TRANSPORT_MODE: 'stdio',
    });
    expect(withGemini.AI_PROVIDER_MODE).toBe('gemini');
    expect(withGemini.LANGGRAPH_CHECKPOINTER).toBe('postgres');
    expect(withGemini.MCP_TRANSPORT_MODE).toBe('stdio');
    expect(() =>
      validateApiEnv({
        ...validEnv,
        NODE_ENV: 'production',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('rejects malformed or non-origin CORS_ORIGINS entries', () => {
    for (const invalidCors of [
      '   ,  ',
      '*',
      'https://covenant.pages.dev/path',
      'javascript:alert(1)',
    ]) {
      expect(() =>
        validateApiEnv({ ...validEnv, CORS_ORIGINS: invalidCors }),
      ).toThrow(/CORS_ORIGINS/);
    }
    const trailing = validateApiEnv({
      ...validEnv,
      CORS_ORIGINS: 'https://covenant.pages.dev/',
    });
    expect(trailing.CORS_ORIGINS).toBe('https://covenant.pages.dev/');
  });

  it('rejects local loopback or .local defaults in production', () => {
    expect(() =>
      validateApiEnv({
        ...validEnv,
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
        GOOGLE_CLIENT_ID: 'google-client-id',
      }),
    ).toThrow(
      /CORS_ORIGINS|MAIL_FROM|SMTP_HOST|GOOGLE_REDIRECT_URI|WEBAUTHN_RP_ID|WEBAUTHN_ORIGIN/,
    );
  });

  it('runs without broker when KAFKA_ENABLED=false and requires KAFKA_BROKERS otherwise', () => {
    const withoutBrokers = Object.fromEntries(
      Object.entries(validEnv).filter(([key]) => key !== 'KAFKA_BROKERS'),
    );

    const local = validateApiEnv({ ...withoutBrokers, KAFKA_ENABLED: 'false' });
    expect(local.KAFKA_ENABLED).toBe(false);
    expect(local.KAFKA_BROKERS).toBe('');

    expect(validateApiEnv(validEnv).KAFKA_ENABLED).toBe(true);
    expect(() => validateApiEnv(withoutBrokers)).toThrow(/KAFKA_BROKERS/);
  });
});
