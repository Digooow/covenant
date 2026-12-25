import type { ConfigService } from '@nestjs/config';
import { type KafkaConfig, type SASLOptions, logLevel } from 'kafkajs';
import type { ApiEnvConfig } from '../config/env.schema';

function normalizePem(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('base64:')) {
    return Buffer.from(trimmed.slice('base64:'.length), 'base64').toString(
      'utf8',
    );
  }
  return trimmed.replaceAll(String.raw`\n`, '\n');
}

function buildSaslOptions(
  config: ConfigService<ApiEnvConfig, true>,
): SASLOptions | undefined {
  const mechanism = config.get('KAFKA_SASL_MECHANISM', { infer: true });
  const username = config.get('KAFKA_SASL_USERNAME', { infer: true }).trim();
  const password = config.get('KAFKA_SASL_PASSWORD', { infer: true }).trim();
  if (!mechanism || !username || !password) {
    return undefined;
  }
  return { mechanism, username, password };
}

export function buildKafkaClientConfig(
  config: ConfigService<ApiEnvConfig, true>,
): KafkaConfig {
  const brokers = config
    .get('KAFKA_BROKERS', { infer: true })
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const sslEnabled = config.get('KAFKA_SSL', { infer: true });
  const caPem = normalizePem(config.get('KAFKA_SSL_CA_PEM', { infer: true }));
  const certPem = normalizePem(
    config.get('KAFKA_SSL_CERT_PEM', { infer: true }),
  );
  const keyPem = normalizePem(config.get('KAFKA_SSL_KEY_PEM', { infer: true }));
  const sasl = buildSaslOptions(config);
  const connectTimeoutMs = config.get('KAFKA_CONNECT_TIMEOUT_MS', {
    infer: true,
  });

  const sslConfig =
    sslEnabled || caPem || certPem || keyPem
      ? {
          rejectUnauthorized: true,
          ...(caPem ? { ca: [caPem] } : {}),
          ...(certPem ? { cert: certPem } : {}),
          ...(keyPem ? { key: keyPem } : {}),
        }
      : undefined;

  return {
    clientId: 'covenant-api',
    brokers,
    connectionTimeout: connectTimeoutMs,
    requestTimeout: connectTimeoutMs,
    retry: { retries: 3, initialRetryTime: 200 },
    logLevel: logLevel.ERROR,
    ...(sslConfig ? { ssl: sslConfig } : {}),
    ...(sasl ? { sasl } : {}),
  };
}
