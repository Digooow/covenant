import { Inject, Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type AdminRedisPurgeablePrefix,
  type AdminRedisQuery,
  type AdminRedisSummaryResponse,
  HEALTH_PROBE_TIMEOUT_MS,
  formatUnknownError,
} from '@covenant/shared';
import type Redis from 'ioredis';
import {
  collectRedisAdminSummary,
  unlinkRedisKeysByPrefix,
} from './redis-admin.util';
import {
  type ThrottleRecord,
  createLazyRedisClient,
  createThrottledErrorReporter,
  parseRedisJson,
  waitForRedisReady,
} from './redis-client.util';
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
  evalIncrementByWithTtl,
  evalIncrementWithTtl,
  evalThrottle,
  idempotencyLockKey,
  traceRedisOperation,
} from './redis-counters.util';

@Injectable()
export class RedisService
  implements SessionRepository, OtpStore, OnModuleDestroy
{
  private readonly client: Redis;
  private connectPromise: Promise<void> | null = null;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
    @Optional() private readonly logger?: StructuredLoggerService,
  ) {
    this.client = createLazyRedisClient(
      config.get('REDIS_URL', { infer: true }),
    );
    this.client.on(
      'error',
      createThrottledErrorReporter((error) => {
        this.logger?.emitEvent(
          'warn',
          `Redis client error: ${formatUnknownError(error)}`,
          { context: RedisService.name, errorCode: 'REDIS_CLIENT_ERROR' },
        );
      }),
    );
  }

  async ensureConnected(): Promise<void> {
    if (this.client.status === 'ready') {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    const pending =
      this.client.status === 'wait' || this.client.status === 'end'
        ? this.client.connect()
        : waitForRedisReady(this.client, HEALTH_PROBE_TIMEOUT_MS);
    this.connectPromise = pending.finally(() => {
      this.connectPromise = null;
    });
    return this.connectPromise;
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
    return parseRedisJson<T>(raw);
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
    return parseRedisJson<T>(raw);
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
    const key = idempotencyLockKey(consumerGroup, eventId);
    const result = await this.client.set(key, '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async releaseIdempotencyLock(
    consumerGroup: string,
    eventId: string,
  ): Promise<void> {
    await this.delKeys(idempotencyLockKey(consumerGroup, eventId));
  }

  async incrementCounterWithTtl(
    key: string,
    ttlSeconds: number,
  ): Promise<number> {
    return this.traceRedis('eval.incr_ttl', async () => {
      await this.ensureConnected();
      return evalIncrementWithTtl(this.client, key, ttlSeconds);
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
      return evalIncrementByWithTtl(this.client, key, safeDelta, ttlSeconds);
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
    return traceRedisOperation(this.telemetry, operation, fn);
  }

  async incrementThrottle(
    key: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): Promise<ThrottleRecord> {
    await this.ensureConnected();
    return evalThrottle(this.client, { key, ttlMs, limit, blockDurationMs });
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
