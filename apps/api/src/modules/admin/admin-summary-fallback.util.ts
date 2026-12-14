import {
  ADMIN_REDIS_ALLOWED_PREFIXES,
  type AdminKafkaSummaryResponse,
  type AdminRedisSummaryResponse,
  KAFKA_TOPICS,
  type ReadinessResponse,
  ReadinessResponseSchema,
} from '@covenant/shared';
import { ADMIN_REDIS_SENSITIVE_PREFIXES } from '../../infra/redis-admin.util';
import type { InfraProbesService } from '../../infra/infra-probes.service';

export function buildRedisSummaryFallback(): AdminRedisSummaryResponse {
  return {
    available: false,
    usedMemoryHuman: '0B',
    dbSize: 0,
    hitRatio: 0,
    namespaces: ADMIN_REDIS_ALLOWED_PREFIXES.map((prefix) => ({
      prefix,
      keysCount: 0,
      sensitive: ADMIN_REDIS_SENSITIVE_PREFIXES.has(prefix),
    })),
    sampleKeys: [],
    cachedAt: new Date().toISOString(),
  };
}

export function putBoundedRedisSummaryCache(
  cache: Map<string, { expiresAt: number; payload: AdminRedisSummaryResponse }>,
  cacheKey: string,
  payload: AdminRedisSummaryResponse,
  ttlMs: number,
  maxEntries: number,
): void {
  if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(cacheKey, { expiresAt: Date.now() + ttlMs, payload });
}

export function buildReadinessResponse(
  dependencies: Awaited<ReturnType<InfraProbesService['checkAll']>>,
): ReadinessResponse {
  const allUp = [
    dependencies.postgres,
    dependencies.redis,
    dependencies.kafka,
    dependencies.s3,
  ].every((dep) => dep.status === 'up');
  return ReadinessResponseSchema.parse({
    status: allUp ? 'ok' : 'degraded',
    service: 'covenant-api',
    timestamp: new Date().toISOString(),
    uptimeSec: Math.round(process.uptime() * 100) / 100,
    dependencies,
  });
}

export function buildKafkaSummaryFallback(): AdminKafkaSummaryResponse {
  return {
    available: false,
    topics: [],
    consumerGroups: [],
    dlqTopic: KAFKA_TOPICS.DLQ,
    dlqEstimatedCount: 0,
    checkedAt: new Date().toISOString(),
  };
}
