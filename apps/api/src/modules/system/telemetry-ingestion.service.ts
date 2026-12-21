import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  type ClientErrorReport,
  type ClientRumBatch,
  type TelemetryIngestAck,
  TelemetryIngestAckSchema,
  type WorldPerfSessionSummary,
} from '@covenant/shared';
import {
  redactSensitiveText,
  StructuredLoggerService,
} from '../../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';

@Injectable()
export class TelemetryIngestionService {
  constructor(
    private readonly logger: StructuredLoggerService,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {}

  ingestRumBatch(
    batch: ClientRumBatch,
    correlationId: string | null,
  ): TelemetryIngestAck {
    for (const sample of batch.samples) {
      this.telemetry?.recordRumSample(sample);
    }
    return TelemetryIngestAckSchema.parse({
      accepted: true,
      count: batch.samples.length,
      correlationId: correlationId ?? batch.traceId ?? null,
    });
  }

  ingestWorldPerfSession(
    summary: WorldPerfSessionSummary,
    correlationId: string | null,
  ): TelemetryIngestAck {
    this.telemetry?.recordWorldPerfSession?.(summary);
    return TelemetryIngestAckSchema.parse({
      accepted: true,
      count: 1,
      correlationId: correlationId ?? summary.traceId ?? null,
    });
  }

  ingestClientError(
    report: ClientErrorReport,
    correlationId: string | null,
    requestTraceId: string | null,
  ): TelemetryIngestAck {
    const resolvedTraceId = report.traceId ?? requestTraceId ?? null;
    const safeName = redactSensitiveText(report.name);
    const safeMessage = redactSensitiveText(report.message);
    const safeRoute = redactSensitiveText(report.route);
    const errorCode = 'CLIENT_UI_ERROR';

    this.telemetry?.recordUnhandledError('web', errorCode);
    this.logger.emitEvent(
      'error',
      `Client UI crash on ${safeRoute}: ${safeName}: ${safeMessage}`,
      {
        context: TelemetryIngestionService.name,
        errorCode,
        traceId: resolvedTraceId,
      },
    );

    return TelemetryIngestAckSchema.parse({
      accepted: true,
      count: 1,
      correlationId: correlationId ?? resolvedTraceId,
    });
  }
}
