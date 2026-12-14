import { Injectable } from '@nestjs/common';
import { formatUnknownError } from '@covenant/shared';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from '../../infra/redis.service';
import { StructuredLoggerService } from '../telemetry/structured-logger.service';

type ThrottleRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

interface MemoryThrottleEntry {
  hits: number;
  expiresAt: number;
  blockedUntil: number;
}

const MAX_FALLBACK_ENTRIES = 2_000;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly fallbackBuckets = new Map<string, MemoryThrottleEntry>();

  constructor(
    private readonly redis: RedisService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottleRecord> {
    const namespacedKey = `${throttlerName}:${key}`;
    try {
      return await this.redis.incrementThrottle(
        namespacedKey,
        ttl,
        limit,
        blockDuration,
      );
    } catch (error) {
      this.logger.emitEvent(
        'warn',
        `Redis throttle storage unavailable, using bounded in-memory fallback: ${formatUnknownError(error)}`,
        {
          context: RedisThrottlerStorage.name,
          errorCode: 'REDIS_THROTTLE_DEGRADED',
        },
      );
      return this.incrementInMemoryFallback(
        namespacedKey,
        ttl,
        limit,
        blockDuration,
      );
    }
  }

  private incrementInMemoryFallback(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): ThrottleRecord {
    const now = Date.now();
    this.pruneOrEvictFallback(now);
    const existing = this.fallbackBuckets.get(key);
    const active =
      existing && existing.expiresAt > now
        ? existing
        : { hits: 0, expiresAt: now + Math.max(1_000, ttl), blockedUntil: 0 };

    if (active.blockedUntil > now) {
      return {
        totalHits: active.hits,
        timeToExpire: Math.max(1, Math.ceil((active.expiresAt - now) / 1000)),
        isBlocked: true,
        timeToBlockExpire: Math.max(
          1,
          Math.ceil((active.blockedUntil - now) / 1000),
        ),
      };
    }

    active.hits += 1;
    const isBlocked = active.hits > limit;
    if (isBlocked && blockDuration > 0) {
      active.blockedUntil = now + blockDuration;
    }
    this.fallbackBuckets.set(key, active);

    return {
      totalHits: active.hits,
      timeToExpire: Math.max(1, Math.ceil((active.expiresAt - now) / 1000)),
      isBlocked,
      timeToBlockExpire: isBlocked
        ? Math.max(1, Math.ceil((active.blockedUntil - now) / 1000))
        : 0,
    };
  }

  private pruneOrEvictFallback(now: number): void {
    if (this.fallbackBuckets.size < MAX_FALLBACK_ENTRIES) {
      return;
    }
    for (const [entryKey, entry] of this.fallbackBuckets) {
      if (entry.expiresAt <= now && entry.blockedUntil <= now) {
        this.fallbackBuckets.delete(entryKey);
      }
    }
    if (this.fallbackBuckets.size >= MAX_FALLBACK_ENTRIES) {
      const oldestKey = this.fallbackBuckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.fallbackBuckets.delete(oldestKey);
      }
    }
  }
}
