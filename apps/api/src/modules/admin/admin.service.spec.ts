import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AuthenticatedAccount } from '../../common/decorators/current-account.decorator';
import type { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import type { TelemetryMetricsPort } from '../../common/telemetry/telemetry.port';
import type { InfraProbesService } from '../../infra/infra-probes.service';
import type { KafkaService } from '../../infra/kafka.service';
import type { RedisService } from '../../infra/redis.service';
import type { AdminRepository } from './admin.repository';
import { AdminService } from './admin.service';

const ACTOR: AuthenticatedAccount = {
  accountId: '550e8400-e29b-41d4-a716-446655440001',
  username: 'WardenAdmin',
  role: 'ADMIN',
  sessionState: 'AUTHENTICATED',
  familyId: '550e8400-e29b-41d4-a716-446655440099',
  sidHash: 'sid-hash',
};

describe('AdminService', () => {
  const buildDeps = () => {
    const repo = {
      getOverviewStats: jest.fn().mockResolvedValue({
        accountsTotal: 12,
        accountsVerified: 10,
        accountsMfa: 4,
        accountsPrivileged: 1,
        new24h: 2,
        new7d: 5,
        new30d: 12,
        charactersTotal: 18,
        booksTotal: 3,
        devkitThreadsTotal: 7,
        outboxPending: 1,
        outboxPublished: 20,
        outboxFailed: 1,
        dailySignups: [{ day: '2026-12-05', count: 2 }],
      }),
      listUsers: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        limit: 20,
        offset: 0,
      }),
      getDatabaseSummary: jest.fn(),
      retryFailedOutboxEvent: jest.fn(),
    } as unknown as jest.Mocked<AdminRepository>;

    const store = new Map<string, string>();
    const redis = {
      getString: jest.fn((key: string) =>
        Promise.resolve(store.get(key) ?? null),
      ),
      getJson: jest.fn((key: string) => {
        const raw = store.get(key);
        return Promise.resolve(raw ? (JSON.parse(raw) as unknown) : null);
      }),
      setJsonEx: jest.fn((key: string, _ttl: number, value: unknown) => {
        store.set(key, JSON.stringify(value));
        return Promise.resolve();
      }),
      incrementCounterWithTtl: jest.fn((key: string) => {
        const next = Number(store.get(key) ?? '0') + 1;
        store.set(key, String(next));
        return Promise.resolve(next);
      }),
      inspectAdminSummary: jest.fn().mockResolvedValue({
        available: true,
        usedMemoryHuman: '1.2M',
        dbSize: 42,
        hitRatio: 0.92,
        namespaces: [{ prefix: 'world:', keysCount: 15, sensitive: false }],
        sampleKeys: [{ key: 'world:presence:atlas', ttlSec: 600 }],
        cachedAt: new Date().toISOString(),
      }),
      unlinkCachePrefix: jest.fn().mockResolvedValue(4),
    } as unknown as jest.Mocked<RedisService>;

    const kafka = {
      inspectAdminSummary: jest.fn().mockResolvedValue({
        available: true,
        topics: [
          {
            topic: 'covenant.world.events.v1',
            partitionsCount: 2,
            highWatermarkTotal: 14,
          },
        ],
        consumerGroups: [{ groupId: 'covenant-world-ticker', totalLag: 0 }],
        dlqTopic: 'covenant.dlq.v1',
        dlqEstimatedCount: 0,
        checkedAt: new Date().toISOString(),
      }),
    } as unknown as jest.Mocked<KafkaService>;

    const probes = {
      checkAll: jest.fn().mockResolvedValue({
        postgres: { status: 'up', latencyMs: 1 },
        redis: { status: 'up', latencyMs: 1 },
        kafka: { status: 'up', latencyMs: 1 },
        s3: { status: 'up', latencyMs: 1 },
      }),
    } as unknown as InfraProbesService;

    const telemetry = {
      getSnapshot: jest.fn().mockReturnValue({
        service: 'covenant-api',
        otelSdkActive: false,
        generatedAt: new Date().toISOString(),
        http: {
          totalRequests: 10,
          error5xxCount: 0,
          errorRate5xx: 0,
          latencyMs: { p50: 4, p95: 10, p99: 12 },
        },
        redisCache: { hits: 5, misses: 1, staleFallbacks: 0, hitRatio: 0.8333 },
        database: { queryCount: 8, p95DurationMs: 5 },
        messaging: { publishedCount: 2, consumedCount: 2, dlqCount: 0 },
        websocket: { activeConnections: 1, broadcastCount: 2 },
        observability: {
          otelLogsActive: false,
          unhandledApiErrors: 0,
          clientUiErrors: 0,
          rumSamplesCount: 0,
        },
        business: {
          accountRegistrationsTotal: 1,
          accountLoginsTotal: 2,
          characterCreatedTotal: 3,
          devkitRunsTotal: 4,
        },
      }),
    } as unknown as TelemetryMetricsPort;

    const auditTrail = {
      record: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AuditTrailService>;

    return {
      repo,
      redis,
      kafka,
      probes,
      telemetry,
      auditTrail,
      service: new AdminService(
        repo,
        redis,
        kafka,
        probes,
        telemetry,
        auditTrail,
      ),
    };
  };

  it('aggregates overview KPIs and caches Redis summary for 30s', async () => {
    const { service, redis, auditTrail } = buildDeps();

    const overview = await service.getOverview();
    expect(overview.accounts.total).toBe(12);
    expect(overview.redis.dbSize).toBe(42);
    expect(overview.kafka.topicsCount).toBe(1);

    await service.getRedisSummary(
      ACTOR,
      { prefix: 'world:', limit: 25 },
      'trace-1',
    );
    await service.getRedisSummary(
      ACTOR,
      { prefix: 'world:', limit: 25 },
      'trace-2',
    );
    expect(redis.inspectAdminSummary).toHaveBeenCalledTimes(2);
    expect(auditTrail.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.redis.viewed' }),
    );
  });

  it('validates outbox retry states and audits cache purge', async () => {
    const { service, repo, redis, auditTrail } = buildDeps();
    const eventId = '550e8400-e29b-41d4-a716-446655440555';

    repo.retryFailedOutboxEvent
      .mockResolvedValueOnce({ status: 'not_found' })
      .mockResolvedValueOnce({
        status: 'invalid_state',
        currentStatus: 'PUBLISHED',
      })
      .mockResolvedValueOnce({
        status: 'applied',
        payload: { retried: true, eventId, status: 'PENDING' },
      });

    await expect(
      service.retryOutboxEvent(ACTOR, eventId, null),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.retryOutboxEvent(ACTOR, eventId, null),
    ).rejects.toThrow(ConflictException);
    expect(await service.retryOutboxEvent(ACTOR, eventId, 't-1')).toEqual({
      retried: true,
      eventId,
      status: 'PENDING',
    });

    const purge = await service.purgeRedisCache(
      ACTOR,
      { confirm: true, prefix: 'world:presence:' },
      't-2',
    );
    expect(purge).toEqual({ unlinkedCount: 4, prefix: 'world:presence:' });
    expect(redis.unlinkCachePrefix).toHaveBeenCalledWith('world:presence:');
    expect(auditTrail.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.redis.cache.purged' }),
    );
  });

  it('shares and invalidates the Redis summary cache across replicas', async () => {
    const deps = buildDeps();
    const replicaB = new AdminService(
      deps.repo,
      deps.redis,
      deps.kafka,
      deps.probes,
      deps.telemetry,
      deps.auditTrail,
    );

    await deps.service.getRedisSummary(
      ACTOR,
      { prefix: 'world:', limit: 10 },
      'trace-a1',
    );
    await replicaB.getRedisSummary(
      ACTOR,
      { prefix: 'world:', limit: 10 },
      'trace-b1',
    );
    expect(deps.redis.inspectAdminSummary).toHaveBeenCalledTimes(1);

    await deps.service.purgeRedisCache(
      ACTOR,
      { confirm: true, prefix: 'world:presence:' },
      'trace-purge',
    );
    await replicaB.getRedisSummary(
      ACTOR,
      { prefix: 'world:', limit: 10 },
      'trace-b2',
    );
    expect(deps.redis.inspectAdminSummary).toHaveBeenCalledTimes(2);
  });
});
