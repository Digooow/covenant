import { Inject, Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ThrottlerStorage } from '@nestjs/throttler';
import {
  type AdminRedisPurgeablePrefix,
  type AdminRedisQuery,
  type AdminRedisSummaryResponse,
  HEALTH_PROBE_TIMEOUT_MS,
  formatUnknownError,
} from '@covenant/shared';
import Redis from 'ioredis';
import {
  collectRedisAdminSummary,
  unlinkRedisKeysByPrefix,
} from './redis-admin.util';
import { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../config/env.schema';
import type {
  OtpStore,
  SessionRepository,
} from '../modules/auth/auth-storage.ports';
import {
  INCRBY_WITH_TTL_LUA_SCRIPT,
  INCR_WITH_TTL_LUA_SCRIPT,
  THROTTLE_LUA_SCRIPT,
} from './redis-lua.scripts';

type ThrottleRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

@Injectable()
export class RedisService
  implements SessionRepository, OtpStore, OnModuleDestroy
{
  private readonly client: Redis;
  private connectPromise: Promise<void> | null = null;
  private lastErrorLogMs = 0;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
    @Optional() private readonly logger?: StructuredLoggerService,
  ) {
    const redisUrl = config.get('REDIS_URL', { infer: true });
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: HEALTH_PROBE_TIMEOUT_MS,
      commandTimeout: HEALTH_PROBE_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      ...(redisUrl.startsWith('rediss://') ? { tls: {} } : {}),
    });

    this.client.on('error', (error: unknown) => {
      const now = Date.now();
      if (now - this.lastErrorLogMs < 15_000) {
        return;
      }
      this.lastErrorLogMs = now;
      this.logger?.emitEvent(
        'warn',
        `Redis client error: ${formatUnknownError(error)}`,
        { context: RedisService.name, errorCode: 'REDIS_CLIENT_ERROR' },
      );
    });
  }

  async ensureConnected(): Promise<void> {
    if (this.client.status === 'ready') {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    if (this.client.status === 'wait' || this.client.status === 'end') {
      this.connectPromise = this.client.connect().finally(() => {
        this.connectPromise = null;
      });
      return this.connectPromise;
    }
  }

  async ping(): Promise<string> {
    await this.ensureConnected();
    return String(await this.client.ping());
  }

  async getString(key: string): Promise<string | null> {
    return this.traceRedis('get', async () => {
      await this.ensureConnected();
      return this.client.get(key);
    });
  }

  async setStringEx(
    key: string,
    ttlSeconds: number,
    value: string,
  ): Promise<void> {
    await this.traceRedis('setex', async () => {
      await this.ensureConnected();
      await this.client.set(key, value, 'EX', ttlSeconds);
    });
  }

  async setStringNxEx(
    key: string,
    ttlSeconds: number,
    value: string,
  ): Promise<boolean> {
    return this.traceRedis('setnx', async () => {
      await this.ensureConnected();
      const res = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
      return res === 'OK';
    });
  }

  async delKeys(...keys: string[]): Promise<number> {
    if (keys.length === 0) {
      return 0;
    }
    return this.traceRedis('del', async () => {
      await this.ensureConnected();
      return this.client.del(...keys);
    });
  }

  async consumeString(key: string): Promise<string | null> {
    return this.traceRedis('getdel', async () => {
      await this.ensureConnected();
      return this.client.getdel(key);
    });
  }

  async consumeJson<T>(key: string): Promise<T | null> {
    const raw = await this.consumeString(key);
    return this.safeParseJson<T>(raw);
  }

  async addToSetWithTtl(
    key: string,
    member: string,
    ttlSeconds: number,
  ): Promise<void> {
    await this.ensureConnected();
    const pipeline = this.client.multi();
    pipeline.sadd(key, member);
    pipeline.expire(key, ttlSeconds);
    await pipeline.exec();
  }

  async getSetMembers(key: string): Promise<string[]> {
    await this.ensureConnected();
    return this.client.smembers(key);
  }

  async removeSetMembers(key: string, ...members: string[]): Promise<void> {
    if (members.length === 0) {
      return;
    }
    await this.ensureConnected();
    await this.client.srem(key, ...members);
  }

  async getJson<T>(key: string): Promise<T | null> {
    await this.ensureConnected();
    const raw = await this.client.get(key);
    return this.safeParseJson<T>(raw);
  }

  private safeParseJson<T>(raw: string | null): T | null {
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJsonEx(
    key: string,
    ttlSeconds: number,
    value: unknown,
  ): Promise<void> {
    await this.ensureConnected();
    await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }

  async acquireIdempotencyLock(
    consumerGroup: string,
    eventId: string,
    ttlSeconds = 86400,
  ): Promise<boolean> {
    await this.ensureConnected();
    const key = `idemp:${consumerGroup}:${eventId}`;
    const result = await this.client.set(key, '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async releaseIdempotencyLock(
    consumerGroup: string,
    eventId: string,
  ): Promise<void> {
    await this.delKeys(`idemp:${consumerGroup}:${eventId}`);
  }

  async incrementCounterWithTtl(
    key: string,
    ttlSeconds: number,
  ): Promise<number> {
    return this.traceRedis('eval.incr_ttl', async () => {
      await this.ensureConnected();
      const rawResult = await this.client.eval(
        INCR_WITH_TTL_LUA_SCRIPT,
        1,
        key,
        String(Math.max(1, ttlSeconds)),
      );
      return Number(rawResult ?? 1);
    });
  }

  async incrementByWithTtl(
    key: string,
    delta: number,
    ttlSeconds: number,
  ): Promise<number> {
    const safeDelta = Math.max(0, Math.trunc(delta));
    if (safeDelta === 0) {
      const current = await this.getString(key);
      return current ? Number(current) || 0 : 0;
    }
    return this.traceRedis('eval.incrby_ttl', async () => {
      await this.ensureConnected();
      const rawResult = await this.client.eval(
        INCRBY_WITH_TTL_LUA_SCRIPT,
        1,
        key,
        String(safeDelta),
        String(Math.max(1, ttlSeconds)),
      );
      return Number(rawResult ?? safeDelta);
    });
  }

  async evalScript(
    operation: string,
    script: string,
    keys: readonly string[],
    args: readonly string[],
  ): Promise<unknown> {
    return this.traceRedis(`eval.${operation}`, async () => {
      await this.ensureConnected();
      return this.client.eval(script, keys.length, ...keys, ...args);
    });
  }

  private traceRedis<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    if (!this.telemetry) {
      return fn();
    }
    return this.telemetry.withSpan(
      `redis.${operation}`,
      { 'db.system': 'redis', 'db.operation.name': operation },
      fn,
    );
  }

  async incrementThrottle(
    key: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): Promise<ThrottleRecord> {
    await this.ensureConnected();
    const rawResult = (await this.client.eval(
      THROTTLE_LUA_SCRIPT,
      2,
      `rl:hits:${key}`,
      `rl:block:${key}`,
      String(Math.max(1000, ttlMs)),
      String(limit),
      String(Math.max(0, blockDurationMs)),
    )) as [number, number, number, number];

    return {
      totalHits: Number(rawResult[0] ?? 1),
      timeToExpire: Number(rawResult[1] ?? Math.ceil(ttlMs / 1000)),
      isBlocked: Number(rawResult[2] ?? 0) === 1,
      timeToBlockExpire: Number(rawResult[3] ?? 0),
    };
  }

  async inspectAdminSummary(
    prefixes: readonly string[],
    query: AdminRedisQuery,
  ): Promise<AdminRedisSummaryResponse> {
    await this.ensureConnected();
    return collectRedisAdminSummary({
      client: this.client,
      prefixes,
      query,
    });
  }

  async unlinkCachePrefix(prefix: AdminRedisPurgeablePrefix): Promise<number> {
    await this.ensureConnected();
    return unlinkRedisKeysByPrefix(this.client, prefix);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status === 'end' || this.client.status === 'wait') {
      return;
    }
    await this.client.quit().catch(() => {
      this.client.disconnect();
    });
  }
}
