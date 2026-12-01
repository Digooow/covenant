import type {
  Counter,
  Histogram,
  Meter,
  UpDownCounter,
} from '@opentelemetry/api';

export interface OtelInstruments {
  readonly httpDurationHistogram: Histogram;
  readonly httpErrorCounter: Counter;
  readonly cacheOutcomeCounter: Counter;
  readonly dbDurationHistogram: Histogram;
  readonly kafkaPublishCounter: Counter;
  readonly kafkaConsumeCounter: Counter;
  readonly kafkaConsumeDurationHistogram: Histogram;
  readonly wsConnectionsGauge: UpDownCounter;
  readonly webVitalsHistogram: Histogram;
  readonly unhandledErrorsCounter: Counter;
  readonly clientUiErrorsCounter: Counter;
  readonly aiExecutionsCounter: Counter;
  readonly aiDurationHistogram: Histogram;
  readonly aiTokensCounter: Counter;
}

export function createOtelInstruments(meter: Meter): OtelInstruments {
  return {
    httpDurationHistogram: meter.createHistogram(
      'http.server.request.duration',
      { unit: 'ms' },
    ),
    httpErrorCounter: meter.createCounter('http.server.errors_5xx'),
    cacheOutcomeCounter: meter.createCounter('cache.covenant.outcomes'),
    dbDurationHistogram: meter.createHistogram('db.prisma.query.duration', {
      unit: 'ms',
    }),
    kafkaPublishCounter: meter.createCounter('messaging.kafka.published'),
    kafkaConsumeCounter: meter.createCounter('messaging.kafka.consumed'),
    kafkaConsumeDurationHistogram: meter.createHistogram(
      'messaging.kafka.consume.duration',
      { unit: 'ms' },
    ),
    wsConnectionsGauge: meter.createUpDownCounter(
      'ws.world.active_connections',
    ),
    webVitalsHistogram: meter.createHistogram('web.vitals.value', {
      unit: 'ms',
    }),
    unhandledErrorsCounter: meter.createCounter('app.unhandled_errors'),
    clientUiErrorsCounter: meter.createCounter('client.ui_errors'),
    aiExecutionsCounter: meter.createCounter('ai.devkit.executions'),
    aiDurationHistogram: meter.createHistogram('ai.devkit.duration', {
      unit: 'ms',
    }),
    aiTokensCounter: meter.createCounter('ai.devkit.tokens'),
  };
}

export function pushLatencySample(buffer: number[], value: number): void {
  const normalized = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (buffer.length >= 512) {
    buffer.shift();
  }
  buffer.push(normalized);
}

export function computeLatencyPercentile(
  samples: readonly number[],
  p: number,
): number {
  if (samples.length === 0) {
    return 0;
  }
  const sorted = samples.slice().sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number((sorted[idx] ?? 0).toFixed(2));
}

export function buildAiTelemetrySnapshot(params: {
  readonly runsCount: number;
  readonly ragRetrievalsCount: number;
  readonly mcpCallsCount: number;
  readonly fallbackCount: number;
  readonly latenciesMs: readonly number[];
}) {
  return {
    runsCount: params.runsCount,
    ragRetrievalsCount: params.ragRetrievalsCount,
    mcpCallsCount: params.mcpCallsCount,
    fallbackCount: params.fallbackCount,
    p95DurationMs: computeLatencyPercentile(params.latenciesMs, 95),
  };
}

function computeRatio(part: number, total: number): number {
  return total > 0 ? Number((part / total).toFixed(4)) : 0;
}

export interface TelemetrySnapshotInput {
  readonly otelSdkActive: boolean;
  readonly otelLogsActive: boolean;
  readonly sentryEnabled: boolean;
  readonly httpLatenciesMs: readonly number[];
  readonly dbLatenciesMs: readonly number[];
  readonly aiLatenciesMs: readonly number[];
  readonly totalHttpRequests: number;
  readonly error5xxCount: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly cacheStaleFallbacks: number;
  readonly dbQueryCount: number;
  readonly kafkaPublishedCount: number;
  readonly kafkaConsumedCount: number;
  readonly kafkaDlqCount: number;
  readonly wsActiveConnections: number;
  readonly wsBroadcastCount: number;
  readonly unhandledApiErrors: number;
  readonly clientUiErrors: number;
  readonly rumSamplesCount: number;
  readonly aiRunsCount: number;
  readonly aiRagRetrievalsCount: number;
  readonly aiMcpCallsCount: number;
  readonly aiFallbackCount: number;
}

export function buildTelemetrySnapshotPayload(params: TelemetrySnapshotInput) {
  const cacheTotal =
    params.cacheHits + params.cacheMisses + params.cacheStaleFallbacks;
  return {
    service: 'covenant-api' as const,
    otelSdkActive: params.otelSdkActive,
    generatedAt: new Date().toISOString(),
    http: {
      totalRequests: params.totalHttpRequests,
      error5xxCount: params.error5xxCount,
      errorRate5xx: computeRatio(
        params.error5xxCount,
        params.totalHttpRequests,
      ),
      latencyMs: {
        p50: computeLatencyPercentile(params.httpLatenciesMs, 50),
        p95: computeLatencyPercentile(params.httpLatenciesMs, 95),
        p99: computeLatencyPercentile(params.httpLatenciesMs, 99),
      },
    },
    redisCache: {
      hits: params.cacheHits,
      misses: params.cacheMisses,
      staleFallbacks: params.cacheStaleFallbacks,
      hitRatio: computeRatio(params.cacheHits, cacheTotal),
    },
    database: {
      queryCount: params.dbQueryCount,
      p95DurationMs: computeLatencyPercentile(params.dbLatenciesMs, 95),
    },
    messaging: {
      publishedCount: params.kafkaPublishedCount,
      consumedCount: params.kafkaConsumedCount,
      dlqCount: params.kafkaDlqCount,
    },
    websocket: {
      activeConnections: params.wsActiveConnections,
      broadcastCount: params.wsBroadcastCount,
    },
    observability: {
      otelLogsActive: params.otelLogsActive,
      sentryEnabled: params.sentryEnabled,
      unhandledApiErrors: params.unhandledApiErrors,
      clientUiErrors: params.clientUiErrors,
      rumSamplesCount: params.rumSamplesCount,
    },
    ai: buildAiTelemetrySnapshot({
      runsCount: params.aiRunsCount,
      ragRetrievalsCount: params.aiRagRetrievalsCount,
      mcpCallsCount: params.aiMcpCallsCount,
      fallbackCount: params.aiFallbackCount,
      latenciesMs: params.aiLatenciesMs,
    }),
  };
}
