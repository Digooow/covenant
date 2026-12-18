import type Redis from 'ioredis';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import { type ThrottleRecord, toThrottleRecord } from './redis-client.util';
import {
  INCRBY_WITH_TTL_LUA_SCRIPT,
  INCR_WITH_TTL_LUA_SCRIPT,
  THROTTLE_LUA_SCRIPT,
} from './redis-lua.scripts';

const MIN_THROTTLE_TTL_MS = 1000;

export function idempotencyLockKey(
  consumerGroup: string,
  eventId: string,
): string {
  return `idemp:${consumerGroup}:${eventId}`;
}

export function traceRedisOperation<T>(
  telemetry: TelemetryMetricsPort | undefined,
  operation: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (!telemetry) {
    return fn();
  }
  return telemetry.withSpan(
    `redis.${operation}`,
    { 'db.system': 'redis', 'db.operation.name': operation },
    fn,
  );
}

export async function evalIncrementWithTtl(
  client: Redis,
  key: string,
  ttlSeconds: number,
): Promise<number> {
  const rawResult = await client.eval(
    INCR_WITH_TTL_LUA_SCRIPT,
    1,
    key,
    String(Math.max(1, ttlSeconds)),
  );
  return Number(rawResult ?? 1);
}

export async function evalIncrementByWithTtl(
  client: Redis,
  key: string,
  safeDelta: number,
  ttlSeconds: number,
): Promise<number> {
  const rawResult = await client.eval(
    INCRBY_WITH_TTL_LUA_SCRIPT,
    1,
    key,
    String(safeDelta),
    String(Math.max(1, ttlSeconds)),
  );
  return Number(rawResult ?? safeDelta);
}

export async function evalThrottle(
  client: Redis,
  params: {
    readonly key: string;
    readonly ttlMs: number;
    readonly limit: number;
    readonly blockDurationMs: number;
  },
): Promise<ThrottleRecord> {
  const rawResult = (await client.eval(
    THROTTLE_LUA_SCRIPT,
    2,
    `rl:hits:${params.key}`,
    `rl:block:${params.key}`,
    String(Math.max(MIN_THROTTLE_TTL_MS, params.ttlMs)),
    String(params.limit),
    String(Math.max(0, params.blockDurationMs)),
  )) as [number, number, number, number];
  return toThrottleRecord(rawResult, params.ttlMs);
}
