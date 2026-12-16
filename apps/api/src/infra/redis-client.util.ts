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
