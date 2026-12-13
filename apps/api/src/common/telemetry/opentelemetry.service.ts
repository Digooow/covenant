import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SpanStatusCode,
  type Tracer,
  metrics,
  trace,
} from '@opentelemetry/api';
import {
  type ClientRumSample,
  type TelemetrySnapshot,
  TelemetrySnapshotSchema,
  type WorldPerfSessionSummary,
} from '@covenant/shared';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  type OtelInstruments,
  buildTelemetrySnapshotPayload,
  createInitialTelemetryCounters,
  createOtelInstruments,
  pushLatencySample,
} from './otel-instruments.util';
import { accumulateWorldPerfSession } from './world-perf-telemetry.util';
import {
  type OtelSdkBootstrapHandle,
  startOtelNodeSdk,
} from './otel-sdk.bootstrap';
import { getPreloadedOtelHandle } from './otel-preload';
import type {
  AiExecutionTelemetry,
  CacheMetricOutcome,
  ErrorSource,
  KafkaConsumeOutcome,
  TelemetryMetricsPort,
} from './telemetry.port';

@Injectable()
export class OpenTelemetryService
  implements TelemetryMetricsPort, OnModuleInit, OnModuleDestroy
{
  private readonly serviceName: string;
  private readonly serviceVersion: string;
  private readonly environment: string;
  private readonly otelEnabled: boolean;
  private readonly isTestEnv: boolean;
  private readonly otlpEndpoint: string;
  private readonly tracer: Tracer;
  private readonly instruments: OtelInstruments;
  private readonly counters = createInitialTelemetryCounters();
  private sdkHandle: OtelSdkBootstrapHandle | null = null;

  constructor(config: ConfigService<ApiEnvConfig, true>) {
    this.serviceName = config.get('OTEL_SERVICE_NAME', { infer: true });
    this.serviceVersion =
      config.get('OTEL_SERVICE_VERSION', { infer: true }) ?? '0.1.0';
    this.environment = config.get('NODE_ENV', { infer: true });
    this.otelEnabled = config.get('OTEL_ENABLED', { infer: true });
    this.isTestEnv = this.environment === 'test';
    this.otlpEndpoint = config.get('OTEL_EXPORTER_OTLP_ENDPOINT', {
      infer: true,
    });
    this.tracer = trace.getTracer(this.serviceName);
    this.instruments = createOtelInstruments(
      metrics.getMeter(this.serviceName),
    );
  }

  onModuleInit(): void {
    this.sdkHandle =
      getPreloadedOtelHandle() ??
      startOtelNodeSdk({
        enabled: this.otelEnabled,
        isTestEnv: this.isTestEnv,
        serviceName: this.serviceName,
        serviceVersion: this.serviceVersion,
        environment: this.environment,
        otlpEndpoint: this.otlpEndpoint,
      });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sdkHandle) {
      await this.sdkHandle.shutdown().catch(() => undefined);
      this.sdkHandle = null;
    }
  }

  withSpan<T>(
    name: string,
    attributes: Record<string, string | number | boolean>,
    fn: () => Promise<T>,
  ): Promise<T> {
    return this.tracer.startActiveSpan(name, { attributes }, async (span) => {
      try {
        const result = await fn();
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (error) {
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: error instanceof Error ? error.message : 'Span failure',
        });
        if (error instanceof Error) {
          span.recordException(error);
        }
        throw error;
      } finally {
        span.end();
      }
    });
  }

  recordHttpRequest(
    method: string,
    routeGroup: string,
    statusCode: number,
    durationMs: number,
  ): void {
    this.counters.totalHttpRequests += 1;
    pushLatencySample(this.counters.httpLatenciesMs, durationMs);
    this.instruments.httpDurationHistogram.record(durationMs, {
      'http.request.method': method,
      'http.route': routeGroup,
      'http.response.status_code': statusCode,
    });
    if (statusCode >= 500) {
      this.counters.error5xxCount += 1;
      this.instruments.httpErrorCounter.add(1, {
        'http.request.method': method,
        'http.route': routeGroup,
      });
    }
  }

  recordCacheOutcome(outcome: CacheMetricOutcome): void {
    if (outcome === 'hit') this.counters.cacheHits += 1;
    else if (outcome === 'miss') this.counters.cacheMisses += 1;
    else this.counters.cacheStaleFallbacks += 1;
    this.instruments.cacheOutcomeCounter.add(1, { outcome });
  }

  recordDatabaseQuery(target: string, durationMs: number): void {
    this.counters.dbQueryCount += 1;
    pushLatencySample(this.counters.dbLatenciesMs, durationMs);
    this.instruments.dbDurationHistogram.record(durationMs, {
      'db.target': target,
    });
  }

  recordKafkaPublish(topic: string, isDlq: boolean): void {
    if (isDlq) this.counters.kafkaDlqCount += 1;
    else this.counters.kafkaPublishedCount += 1;
    this.instruments.kafkaPublishCounter.add(1, {
      'messaging.destination.name': topic,
      dlq: isDlq,
    });
  }

  recordKafkaConsume(
    topic: string,
    consumerGroup: string,
    outcome: KafkaConsumeOutcome,
    durationMs: number,
  ): void {
    this.counters.kafkaConsumedCount += 1;
    this.instruments.kafkaConsumeCounter.add(1, {
      'messaging.destination.name': topic,
      'messaging.consumer.group.name': consumerGroup,
      outcome,
    });
    this.instruments.kafkaConsumeDurationHistogram.record(durationMs, {
      'messaging.destination.name': topic,
      outcome,
    });
  }

  recordWsConnectionDelta(delta: 1 | -1): void {
    this.counters.wsActiveConnections = Math.max(
      0,
      this.counters.wsActiveConnections + delta,
    );
    this.instruments.wsConnectionsGauge.add(delta);
  }

  recordWsBroadcast(eventType: string, traceId: string | null): void {
    this.counters.wsBroadcastCount += 1;
    const span = this.tracer.startSpan('ws.world.broadcast', {
      attributes: {
        'ws.event_type': eventType,
        ...(traceId ? { 'trace.correlation_id': traceId } : {}),
      },
    });
    span.end();
  }

  recordRumSample(sample: ClientRumSample): void {
    this.counters.rumSamplesCount += 1;
    this.instruments.webVitalsHistogram.record(sample.value, {
      'metric.name': sample.name,
      'http.route': sample.route,
      'hardware.tier': sample.tier,
    });
  }

  recordWorldPerfSession(summary: WorldPerfSessionSummary): void {
    const belowTarget = accumulateWorldPerfSession(
      this.counters.worldPerfByProfile,
      summary,
    );
    const attrs = {
      'hardware.profile': summary.profile,
      'hardware.tier': summary.tier,
      'perf.below_target': belowTarget,
    };
    this.instruments.worldPerfFpsHistogram.record(summary.fpsAvg, attrs);
    this.instruments.worldPerfP99Histogram.record(
      summary.frameTimeP99Ms,
      attrs,
    );
  }

  recordUnhandledError(source: ErrorSource, errorCode: string): void {
    if (source === 'api') {
      this.counters.unhandledApiErrors += 1;
    } else {
      this.counters.clientUiErrors += 1;
      this.instruments.clientUiErrorsCounter.add(1, { error_code: errorCode });
    }
    this.instruments.unhandledErrorsCounter.add(1, {
      source,
      error_code: errorCode,
    });
  }

  recordAiExecution(params: AiExecutionTelemetry): void {
    const {
      stage,
      outcome,
      durationMs,
      tokensUsed = 0,
      fallback = false,
      provider = 'unknown',
    } = params;
    if (stage === 'graph') this.counters.aiRunsCount += 1;
    else if (stage === 'rag') this.counters.aiRagRetrievalsCount += 1;
    else if (stage === 'mcp') this.counters.aiMcpCallsCount += 1;
    if (fallback) this.counters.aiFallbackCount += 1;
    if (stage === 'graph' || stage === 'llm') {
      pushLatencySample(this.counters.aiLatenciesMs, durationMs);
    }
    this.instruments.aiExecutionsCounter.add(1, {
      stage,
      outcome,
      provider,
      fallback,
    });
    this.instruments.aiDurationHistogram.record(durationMs, {
      stage,
      outcome,
      provider,
    });
    if (tokensUsed > 0) {
      this.instruments.aiTokensCounter.add(tokensUsed, { stage, provider });
    }
  }

  recordBusinessRegistration(method: 'password' | 'google'): void {
    this.counters.business.accountRegistrationsTotal += 1;
    this.instruments.businessRegistrationsCounter.add(1, { method });
  }

  recordBusinessLogin(
    method: 'password' | 'google' | 'passkey',
    mfaEnabled: boolean,
  ): void {
    this.counters.business.accountLoginsTotal += 1;
    this.instruments.businessLoginsCounter.add(1, {
      method,
      mfa: String(mfaEnabled),
    });
  }

  recordBusinessCharacterCreated(originKey: string): void {
    this.counters.business.characterCreatedTotal += 1;
    this.instruments.businessCharactersCounter.add(1, { origin: originKey });
  }

  recordBusinessDevkitRun(status: string): void {
    this.counters.business.devkitRunsTotal += 1;
    this.instruments.businessDevkitRunsCounter.add(1, { status });
  }

  getSnapshot(): TelemetrySnapshot {
    return TelemetrySnapshotSchema.parse(
      buildTelemetrySnapshotPayload({
        ...this.counters,
        otelSdkActive: this.sdkHandle?.active ?? false,
        otelLogsActive: this.sdkHandle?.logsActive ?? false,
      }),
    );
  }
}
