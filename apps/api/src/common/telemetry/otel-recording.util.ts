import { SpanStatusCode, type Tracer } from '@opentelemetry/api';
import {
  type OtelInstruments,
  type TelemetryCountersState,
  pushLatencySample,
} from './otel-instruments.util';
import type { AiExecutionTelemetry } from './telemetry.port';

export function runInActiveSpan<T>(
  tracer: Tracer,
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: () => Promise<T>,
): Promise<T> {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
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

export function recordAiExecutionMetrics(
  counters: TelemetryCountersState,
  instruments: OtelInstruments,
  params: AiExecutionTelemetry,
): void {
  const {
    stage,
    outcome,
    durationMs,
    tokensUsed = 0,
    fallback = false,
    provider = 'unknown',
  } = params;
  if (stage === 'graph') counters.aiRunsCount += 1;
  else if (stage === 'rag') counters.aiRagRetrievalsCount += 1;
  else if (stage === 'mcp') counters.aiMcpCallsCount += 1;
  if (fallback) counters.aiFallbackCount += 1;
  if (stage === 'graph' || stage === 'llm') {
    pushLatencySample(counters.aiLatenciesMs, durationMs);
  }
  instruments.aiExecutionsCounter.add(1, {
    stage,
    outcome,
    provider,
    fallback,
  });
  instruments.aiDurationHistogram.record(durationMs, {
    stage,
    outcome,
    provider,
  });
  if (tokensUsed > 0) {
    instruments.aiTokensCounter.add(tokensUsed, { stage, provider });
  }
}
