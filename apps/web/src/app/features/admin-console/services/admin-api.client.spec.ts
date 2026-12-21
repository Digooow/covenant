import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AdminApiClient } from './admin-api.client';

const NOW = '2026-12-20T12:00:00.000Z';
const EVENT_ID = 'f0b5d7a2-1c3e-4f6a-8b9c-0d1e2f3a4b5c';

describe('AdminApiClient', () => {
  let client: AdminApiClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    client = TestBed.inject(AdminApiClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('sends credentials and query filters for overview, users, and database summary', async () => {
    const ovP = firstValueFrom(client.getOverview());
    const ovReq = httpMock.expectOne('/api/v1/admin/overview');
    expect(ovReq.request.withCredentials).toBe(true);
    ovReq.flush({
      accounts: {
        total: 1,
        verified: 1,
        mfaEnabled: 0,
        privileged: 1,
        new24h: 1,
        new7d: 1,
        new30d: 1,
      },
      charactersTotal: 0,
      booksTotal: 0,
      devkitThreadsTotal: 0,
      outbox: { pending: 0, published: 0, failed: 0 },
      redis: { available: true, usedMemoryHuman: '1M', dbSize: 2 },
      kafka: { available: true, topicsCount: 1, totalLag: 0 },
      apiUptimeSec: 12,
      error5xxCount: 0,
      dailySignups: [],
    });
    await expect(ovP).resolves.toMatchObject({ charactersTotal: 0 });

    const usersP = firstValueFrom(
      client.listUsers({ limit: 10, offset: 20, q: 'mara', role: 'ADMIN', verified: 'true' }),
    );
    const usersReq = httpMock.expectOne(
      '/api/v1/admin/users?limit=10&offset=20&q=mara&role=ADMIN&verified=true',
    );
    expect(usersReq.request.withCredentials).toBe(true);
    usersReq.flush({ items: [], total: 0, limit: 10, offset: 20 });
    await usersP;

    const dbP = firstValueFrom(
      client.getDatabaseSummary({ outboxStatus: 'FAILED', limit: 5, offset: 0, auditOffset: 10 }),
    );
    const dbReq = httpMock.expectOne(
      '/api/v1/admin/database/summary?outboxStatus=FAILED&limit=5&offset=0&auditOffset=10',
    );
    expect(dbReq.request.withCredentials).toBe(true);
    dbReq.flush({
      tables: [{ table: 'InventoryItem', rows: 0 }],
      outboxItems: [],
      outboxTotal: 0,
      auditLogs: [],
      auditTotal: 0,
      auditOffset: 10,
      limit: 5,
      offset: 0,
    });
    await dbP;
  });

  it('calls retry, redis summary/purge, kafka summary, and telemetry endpoints', async () => {
    const retryP = firstValueFrom(client.retryOutboxEvent('evt/1'));
    const retryReq = httpMock.expectOne('/api/v1/admin/database/outbox/evt%2F1/retry');
    expect(retryReq.request.method).toBe('POST');
    expect(retryReq.request.withCredentials).toBe(true);
    retryReq.flush({ retried: true, eventId: EVENT_ID, status: 'PENDING' });
    await retryP;

    const redisP = firstValueFrom(client.getRedisSummary({ prefix: 'world:', limit: 10 }));
    const redisReq = httpMock.expectOne('/api/v1/admin/redis/summary?prefix=world:&limit=10');
    redisReq.flush({
      available: true,
      usedMemoryHuman: '2M',
      dbSize: 5,
      hitRatio: 0.9,
      namespaces: [],
      sampleKeys: [],
      cachedAt: NOW,
    });
    await redisP;

    const purgeP = firstValueFrom(
      client.purgeRedisCache({ confirm: true, prefix: 'world:presence:' }),
    );
    const purgeReq = httpMock.expectOne('/api/v1/admin/redis/cache');
    expect(purgeReq.request.method).toBe('DELETE');
    expect(purgeReq.request.body).toEqual({ confirm: true, prefix: 'world:presence:' });
    purgeReq.flush({ unlinkedCount: 3, prefix: 'world:presence:' });
    await purgeP;

    const kafkaP = firstValueFrom(client.getKafkaSummary());
    httpMock.expectOne('/api/v1/admin/kafka/summary').flush({
      available: true,
      topics: [],
      consumerGroups: [],
      dlqTopic: 'covenant.dlq',
      dlqEstimatedCount: 0,
      checkedAt: NOW,
    });
    await kafkaP;

    const telP = firstValueFrom(client.getTelemetry());
    httpMock.expectOne('/api/v1/admin/telemetry').flush({
      snapshot: {
        service: 'covenant-api',
        otelSdkActive: false,
        generatedAt: NOW,
        http: {
          totalRequests: 1,
          error5xxCount: 0,
          errorRate5xx: 0,
          latencyMs: { p50: 1, p95: 2, p99: 3 },
        },
        redisCache: { hits: 0, misses: 0, staleFallbacks: 0, hitRatio: 0 },
        database: { queryCount: 1, p95DurationMs: 1 },
        messaging: { publishedCount: 0, consumedCount: 0, dlqCount: 0 },
        websocket: { activeConnections: 0, broadcastCount: 0 },
        observability: {
          otelLogsActive: false,
          unhandledApiErrors: 0,
          clientUiErrors: 0,
          rumSamplesCount: 0,
        },
        business: {
          accountRegistrationsTotal: 0,
          accountLoginsTotal: 0,
          characterCreatedTotal: 0,
          devkitRunsTotal: 0,
        },
      },
      readiness: null,
      probesAvailable: true,
    });
    await telP;
  });

  it('fails Zod validation on malformed telemetry payload', async () => {
    const promise = firstValueFrom(client.getTelemetry());
    httpMock.expectOne('/api/v1/admin/telemetry').flush({ snapshot: {} });
    await expect(promise).rejects.toThrow();
  });
});
