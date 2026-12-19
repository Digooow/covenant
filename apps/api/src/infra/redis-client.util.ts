import type { ThrottlerStorage } from '@nestjs/throttler';
import { HEALTH_PROBE_TIMEOUT_MS } from '@covenant/shared';
import Redis from 'ioredis';

export type ThrottleRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

export const REDIS_ERROR_LOG_INTERVAL_MS = 15_000;

export function createLazyRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: HEALTH_PROBE_TIMEOUT_MS,
    commandTimeout: HEALTH_PROBE_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    ...(redisUrl.startsWith('rediss://') ? { tls: {} } : {}),
  });
}

/**
 * Espera o cliente ficar `ready`. Com `enableOfflineQueue: false`, um comando
 * enviado em 'connecting'/'reconnecting' falha na hora em vez de esperar.
 */
export function waitForRedisReady(
  client: Redis,
  timeoutMs: number,
): Promise<void> {
  if (client.status === 'ready') {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const settle = (error?: Error) => {
      clearTimeout(timer);
      client.off('ready', onReady);
      client.off('end', onEnd);
      if (error) reject(error);
      else resolve();
    };
    const onReady = () => settle();
    const onEnd = () =>
      settle(new Error('Conexão Redis encerrada antes de ficar pronta.'));
    const timer = setTimeout(
      () => settle(new Error(`Redis não ficou pronto em ${timeoutMs} ms.`)),
      timeoutMs,
    );
    client.once('ready', onReady);
    client.once('end', onEnd);
  });
}

export function createThrottledErrorReporter(
  report: (error: unknown) => void,
  now: () => number = Date.now,
  intervalMs = REDIS_ERROR_LOG_INTERVAL_MS,
): (error: unknown) => void {
  let lastReportMs = Number.NEGATIVE_INFINITY;
  return (error: unknown) => {
    const current = now();
    if (current - lastReportMs < intervalMs) {
      return;
    }
    lastReportMs = current;
    report(error);
  };
}

export function parseRedisJson<T>(raw: string | null): T | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export type RedisPipelineResults = [error: Error | null, result: unknown][];

/**
 * `exec()` do ioredis resolve mesmo quando um comando da transação falha:
 * cada item vem como `[erro, resultado]`. Sem esta checagem a falha some.
 */
export function assertPipelineSucceeded(
  results: RedisPipelineResults | null,
  operation: string,
): void {
  if (!results) {
    throw new Error(`Transação Redis abortada (${operation}).`);
  }
  const failure = results.find(([error]) => error !== null)?.[0];
  if (failure) {
    throw failure;
  }
}

export function toThrottleRecord(
  rawResult: readonly (number | undefined)[],
  ttlMs: number,
): ThrottleRecord {
  return {
    totalHits: Number(rawResult[0] ?? 1),
    timeToExpire: Number(rawResult[1] ?? Math.ceil(ttlMs / 1000)),
    isBlocked: Number(rawResult[2] ?? 0) === 1,
    timeToBlockExpire: Number(rawResult[3] ?? 0),
  };
}
