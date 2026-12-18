const DEFAULT_E2E_ENV: Readonly<Record<string, string>> = {
  NODE_ENV: 'test',
  API_PORT: '3000',
  CORS_ORIGINS: 'http://localhost:4200,http://127.0.0.1:4200',
  APP_ENCRYPTION_KEY:
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  SESSION_TTL_SEC: '900',
  REFRESH_TTL_DAYS: '7',
  OTP_TTL_SEC: '600',
  OTP_MAX_ATTEMPTS: '3',
  COOKIE_SECURE: 'false',
  COOKIE_SAMESITE: 'lax',
  MAIL_TRANSPORT: 'smtp',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  DATABASE_URL: 'postgresql://mock:mock@127.0.0.1:5432/mock',
  DATABASE_URL_UNPOOLED: 'postgresql://mock:mock@127.0.0.1:5432/mock',
  REDIS_URL: 'redis://127.0.0.1:6379',
  KAFKA_BROKERS: '127.0.0.1:19092',
  S3_ENABLED: 'false',
  GOOGLE_CLIENT_ID: 'e2e-google-client',
  GOOGLE_CLIENT_SECRET: 'e2e-google-secret',
  AI_PROVIDER_MODE: 'deterministic',
  LANGGRAPH_CHECKPOINTER: 'memory',
  MCP_TRANSPORT_MODE: 'in-memory',
  DEVKIT_AGENT_ENABLED: 'true',
};

for (const [key, value] of Object.entries(DEFAULT_E2E_ENV)) {
  process.env[key] ??= value;
}
