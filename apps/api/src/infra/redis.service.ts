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
  assertPipelineSucceeded,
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
  AtomicSessionPromotionInput,
  OtpStore,
  SessionRepository,
} from '../modules/auth/auth-storage.ports';
import { PROMOTE_SESSION_LUA_SCRIPT } from './redis-lua.scripts';
import {
  IDEMPOTENCY_LEASE_TTL_SEC,
  acquireIdempotencyLease,
  commitIdempotencyDone,
  evalIncrementByWithTtl,
  evalIncrementWithTtl,
  evalThrottle,
  idempotencyLeaseKey,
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
    return this.runCommand('get', (client) => client.get(key));
  }

  async setStringEx(
    key: string,
    ttlSeconds: number,
    value: string,
  ): Promise<void> {
    await this.runCommand('setex', (client) =>
      client.set(key, value, 'EX', ttlSeconds),
    );
  }

  async setStringNxEx(
    key: string,
    ttlSeconds: number,
    value: string,
  ): Promise<boolean> {
    const res = await this.runCommand('setnx', (client) =>
      client.set(key, value, 'EX', ttlSeconds, 'NX'),
    );
    return res === 'OK';
  }

  async delKeys(...keys: string[]): Promise<number> {
    if (keys.length === 0) {
      return 0;
    }
    return this.runCommand('del', (client) => client.del(...keys));
  }

  async consumeString(key: string): Promise<string | null> {
    return this.runCommand('getdel', (client) => client.getdel(key));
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
    const results = await this.runCommand('multi.sadd_expire', (client) => {
      const pipeline = client.multi();
      pipeline.sadd(key, member);
      pipeline.expire(key, ttlSeconds);
      return pipeline.exec();
    });
    assertPipelineSucceeded(results, 'sadd_expire');
  }

  async getSetMembers(key: string): Promise<string[]> {
    return this.runCommand('smembers', (client) => client.smembers(key));
  }

  async removeSetMembers(key: string, ...members: string[]): Promise<void> {
    if (members.length === 0) {
      return;
    }
    await this.runCommand('srem', (client) => client.srem(key, ...members));
  }

  async promoteSession(input: AtomicSessionPromotionInput): Promise<boolean> {
    const raw = await this.evalScript(
      'promote_session',
      PROMOTE_SESSION_LUA_SCRIPT,
      [input.oldKey, input.newKey, input.indexKey],
      [
        input.expectedAccountId,
        input.expectedState,
        input.oldSidHash,
        input.newSidHash,
        JSON.stringify(input.promotedValue),
        String(Math.max(1, input.ttlSeconds)),
      ],
    );
    return Number(raw) === 1;
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.getString(key);
    return parseRedisJson<T>(raw);
  }

  async setJsonEx(
    key: string,
    ttlSeconds: number,
    value: unknown,
  ): Promise<void> {
    await this.setStringEx(key, ttlSeconds, JSON.stringify(value));
  }

  /** Falso se o evento já foi concluído ou se outro consumidor tem o lease. */
  async acquireIdempotencyLock(
    consumerGroup: string,
    eventId: string,
    leaseTtlSeconds = IDEMPOTENCY_LEASE_TTL_SEC,
  ): Promise<boolean> {
    return this.runCommand('eval.idempotency_acquire', (client) =>
      acquireIdempotencyLease(client, consumerGroup, eventId, leaseTtlSeconds),
    );
  }

  async markIdempotencyDone(group: string, eventId: string): Promise<void> {
    await this.runCommand('multi.idempotency_done', (client) =>
      commitIdempotencyDone(client, group, eventId),
    );
  }

  /** Solta só o lease: o marcador "concluído" nunca é apagado aqui. */
  async releaseIdempotencyLock(
    consumerGroup: string,
    eventId: string,
  ): Promise<void> {
    await this.delKeys(idempotencyLeaseKey(consumerGroup, eventId));
  }

  async incrementCounterWithTtl(
    key: string,
    ttlSeconds: number,
  ): Promise<number> {
    return this.runCommand('eval.incr_ttl', (client) =>
      evalIncrementWithTtl(client, key, ttlSeconds),
    );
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
    return this.runCommand('eval.incrby_ttl', (client) =>
      evalIncrementByWithTtl(client, key, safeDelta, ttlSeconds),
    );
  }

  async evalScript(
    operation: string,
    script: string,
    keys: readonly string[],
    args: readonly string[],
  ): Promise<unknown> {
    return this.runCommand(`eval.${operation}`, (client) =>
      client.eval(script, keys.length, ...keys, ...args),
    );
  }

  async incrementThrottle(
    key: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): Promise<ThrottleRecord> {
    return this.runCommand('eval.throttle', (client) =>
      evalThrottle(client, { key, ttlMs, limit, blockDurationMs }),
    );
  }

  async inspectAdminSummary(
    prefixes: readonly string[],
    query: AdminRedisQuery,
  ): Promise<AdminRedisSummaryResponse> {
    return this.runCommand('scan.admin_summary', (client) =>
      collectRedisAdminSummary({ client, prefixes, query }),
    );
  }

  async unlinkCachePrefix(prefix: AdminRedisPurgeablePrefix): Promise<number> {
    return this.runCommand('unlink.prefix', (client) =>
      unlinkRedisKeysByPrefix(client, prefix),
    );
  }

  /** Conecta sob demanda e registra o span `redis.<operação>` na telemetria. */
  private runCommand<T>(
    operation: string,
    command: (client: Redis) => Promise<T>,
  ): Promise<T> {
    return traceRedisOperation(this.telemetry, operation, async () => {
      await this.ensureConnected();
      return command(this.client);
    });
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
