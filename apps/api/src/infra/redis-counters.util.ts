import type Redis from 'ioredis';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import {
  type ThrottleRecord,
  assertPipelineSucceeded,
  toThrottleRecord,
} from './redis-client.util';
import {
  ACQUIRE_IDEMPOTENCY_LEASE_LUA_SCRIPT,
  INCRBY_WITH_TTL_LUA_SCRIPT,
  INCR_WITH_TTL_LUA_SCRIPT,
  THROTTLE_LUA_SCRIPT,
} from './redis-lua.scripts';

const MIN_THROTTLE_TTL_MS = 1000;

/**
 * Lease curto enquanto um consumidor processa o evento: se o processo cair no
 * meio, o lease expira e a reentrega volta a processar (at-least-once).
 */
export const IDEMPOTENCY_LEASE_TTL_SEC = 120;
/** Marcador gravado só depois do processamento concluído (ou DLQ). */
export const IDEMPOTENCY_DONE_TTL_SEC = 86_400;

/** Chave do marcador "concluído" (mesma chave do lock antigo de 24 h). */
export function idempotencyLockKey(
  consumerGroup: string,
  eventId: string,
): string {
  return `idemp:${consumerGroup}:${eventId}`;
}

export function idempotencyLeaseKey(
  consumerGroup: string,
  eventId: string,
): string {
  return `idemp:lease:${consumerGroup}:${eventId}`;
}

export async function acquireIdempotencyLease(
  client: Redis,
  consumerGroup: string,
  eventId: string,
  leaseTtlSeconds: number,
): Promise<boolean> {
  const rawResult = await client.eval(
    ACQUIRE_IDEMPOTENCY_LEASE_LUA_SCRIPT,
    2,
    idempotencyLockKey(consumerGroup, eventId),
    idempotencyLeaseKey(consumerGroup, eventId),
    String(Math.max(1, leaseTtlSeconds)),
  );
  return Number(rawResult) === 1;
}

/** MULTI: grava o marcador "concluído" e apaga o lease na mesma transação. */
export async function commitIdempotencyDone(
  client: Redis,
  consumerGroup: string,
  eventId: string,
  doneTtlSeconds = IDEMPOTENCY_DONE_TTL_SEC,
): Promise<void> {
  const pipeline = client.multi();
  pipeline.set(
    idempotencyLockKey(consumerGroup, eventId),
    '1',
    'EX',
    doneTtlSeconds,
  );
  pipeline.del(idempotencyLeaseKey(consumerGroup, eventId));
  const results = await pipeline.exec();
  assertPipelineSucceeded(results, 'idempotency_done');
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
