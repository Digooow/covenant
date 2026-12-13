import type { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';
import { OpenTelemetryService } from './opentelemetry.service';
import * as otelPreload from './otel-preload';

function createOtelConfigMock(): ConfigService<ApiEnvConfig, true> {
  const values: Record<string, unknown> = {
    OTEL_SERVICE_NAME: 'covenant-api',
    OTEL_SERVICE_VERSION: '0.1.0',
    OTEL_ENABLED: false,
    NODE_ENV: 'test',
    OTEL_EXPORTER_OTLP_ENDPOINT: '',
  };
  return {
    get: (key: keyof ApiEnvConfig) => values[key],
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('OpenTelemetryService', () => {
  it('computes RED, cache, database, kafka consume, RUM, and observability counters accurately', async () => {
    const service = new OpenTelemetryService(createOtelConfigMock());
    service.onModuleInit();

    for (const ms of [10, 20, 30, 40, 100]) {
      service.recordHttpRequest('GET', '/api/v1/characters', 200, ms);
    }
    service.recordHttpRequest('POST', '/api/v1/auth/login', 503, 200);

    service.recordCacheOutcome('hit');
    service.recordCacheOutcome('hit');
    service.recordCacheOutcome('miss');
    service.recordCacheOutcome('stale-fallback');

    service.recordDatabaseQuery('Account', 12);
    service.recordDatabaseQuery('Character', 48);

    service.recordKafkaPublish('covenant.world.events.v1', false);
    service.recordKafkaPublish('covenant.dlq.v1', true);
    service.recordKafkaConsume(
      'covenant.world.events.v1',
      'covenant-world-ticker',
      'processed',
      14,
    );

    service.recordWsConnectionDelta(1);
    service.recordWsConnectionDelta(1);
    service.recordWsConnectionDelta(-1);
    service.recordWsBroadcast('character.created', 'a'.repeat(32));

    service.recordRumSample({
      name: 'LCP',
      value: 1120,
      route: '/personagem',
      tier: 'ULTRA',
    });
    service.recordWorldPerfSession({
      route: '/mundo/explorar',
      tier: 'BALANCED',
      profile: 'P2',
      coresBucket: '4',
      memoryBucketGb: '8',
      durationSec: 60,
      fpsAvg: 48,
      frameTimeP95Ms: 26,
      frameTimeP99Ms: 38,
      framesOver33Ms: 12,
      framesOver50Ms: 3,
      longTasksCount: 2,
    });
    service.recordUnhandledError('api', 'INTERNAL_SERVER_ERROR');
    service.recordUnhandledError('web', 'CLIENT_UI_ERROR');

    service.recordAiExecution({
      stage: 'rag',
      outcome: 'ok',
      durationMs: 18,
    });
    service.recordAiExecution({
      stage: 'mcp',
      outcome: 'ok',
      durationMs: 22,
    });
    service.recordAiExecution({
      stage: 'graph',
      outcome: 'ok',
      durationMs: 140,
      tokensUsed: 320,
      fallback: true,
      provider: 'deterministic-fallback',
    });

    service.recordBusinessRegistration('password');
    service.recordBusinessLogin('passkey', true);
    service.recordBusinessCharacterCreated('settler');
    service.recordBusinessDevkitRun('COMPLETED');

    const spanValue = await service.withSpan(
      'test.operation',
      { 'test.flag': true },
      () => Promise.resolve(42),
    );
    expect(spanValue).toBe(42);

    const snapshot = service.getSnapshot();
    expect(snapshot.business).toEqual({
      accountRegistrationsTotal: 1,
      accountLoginsTotal: 1,
      characterCreatedTotal: 1,
      devkitRunsTotal: 1,
    });
    expect(snapshot.service).toBe('covenant-api');
    expect(snapshot.otelSdkActive).toBe(false);
    expect(snapshot.http.totalRequests).toBe(6);
    expect(snapshot.http.error5xxCount).toBe(1);
    expect(snapshot.http.errorRate5xx).toBeCloseTo(1 / 6, 3);
    expect(snapshot.http.latencyMs.p50).toBe(30);
    expect(snapshot.http.latencyMs.p95).toBe(200);
    expect(snapshot.redisCache).toEqual({
      hits: 2,
      misses: 1,
      staleFallbacks: 1,
      hitRatio: 0.5,
    });
    expect(snapshot.database).toEqual({
      queryCount: 2,
      p95DurationMs: 48,
    });
    expect(snapshot.messaging).toEqual({
      publishedCount: 1,
      consumedCount: 1,
      dlqCount: 1,
    });
    expect(snapshot.websocket).toEqual({
      activeConnections: 1,
      broadcastCount: 1,
    });
    expect(snapshot.observability).toEqual({
      otelLogsActive: false,
      unhandledApiErrors: 1,
      clientUiErrors: 1,
      rumSamplesCount: 1,
    });
    expect(snapshot.ai).toEqual({
      runsCount: 1,
      ragRetrievalsCount: 1,
      mcpCallsCount: 1,
      fallbackCount: 1,
      p95DurationMs: 140,
    });
    expect(snapshot.worldPerf?.sessionsTotal).toBe(1);
    expect(snapshot.worldPerf?.belowTargetTotal).toBe(1);
    const p2 = snapshot.worldPerf?.byProfile.find((p) => p.profile === 'P2');
    expect(p2).toEqual({
      profile: 'P2',
      sessions: 1,
      belowTargetCount: 1,
      fpsAvgMean: 48,
      p99MsMean: 38,
      framesOver50MsTotal: 3,
    });

    await service.onModuleDestroy();
  });

  it('records exception state and rethrows inside withSpan', async () => {
    const service = new OpenTelemetryService(createOtelConfigMock());
    await expect(
      service.withSpan('failing.span', {}, () =>
        Promise.reject(new Error('upstream down')),
      ),
    ).rejects.toThrow('upstream down');
  });

  it('reuses the SDK handle started by the preload module and shuts it down on destroy', async () => {
    const shutdown = jest.fn().mockResolvedValue(undefined);
    jest.spyOn(otelPreload, 'getPreloadedOtelHandle').mockReturnValue({
      active: true,
      logsActive: true,
      shutdown,
    });
    const service = new OpenTelemetryService(createOtelConfigMock());

    service.onModuleInit();

    const { observability } = service.getSnapshot();
    expect(observability.otelLogsActive).toBe(true);
    await service.onModuleDestroy();
    expect(shutdown).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });
});
