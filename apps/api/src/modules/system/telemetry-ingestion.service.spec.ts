import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { TelemetryMetricsPort } from '../../common/telemetry/telemetry.port';
import { TelemetryIngestionService } from './telemetry-ingestion.service';

describe('TelemetryIngestionService', () => {
  it('records validated Web Vitals RUM samples and returns ingest ack', () => {
    const recordRumSample = jest.fn();
    const service = new TelemetryIngestionService(
      new StructuredLoggerService(),
      { recordRumSample } as unknown as TelemetryMetricsPort,
    );

    const ack = service.ingestRumBatch(
      {
        samples: [
          { name: 'LCP', value: 1420, route: '/personagem', tier: 'ULTRA' },
          { name: 'INP', value: 48, route: '/personagem', tier: 'ULTRA' },
        ],
        traceId: 'a'.repeat(32),
      },
      'b'.repeat(32),
    );

    expect(ack).toEqual({
      accepted: true,
      count: 2,
      correlationId: 'b'.repeat(32),
    });
    expect(recordRumSample).toHaveBeenCalledTimes(2);
  });

  it('forwards sanitized client UI crashes (including name) to metrics and structured logger', () => {
    const recordUnhandledError = jest.fn();
    const emitEvent = jest.fn();
    const service = new TelemetryIngestionService(
      { emitEvent } as unknown as StructuredLoggerService,
      { recordUnhandledError } as unknown as TelemetryMetricsPort,
    );

    const ack = service.ingestClientError(
      {
        name: 'TypeError:user@example.com',
        message: 'Crash with elena@bastion.example',
        route: '/personagem',
        tier: 'BALANCED',
        traceId: 'c'.repeat(32),
      },
      'd'.repeat(32),
      null,
    );

    expect(ack).toEqual({
      accepted: true,
      count: 1,
      correlationId: 'd'.repeat(32),
    });
    expect(recordUnhandledError).toHaveBeenCalledWith('web', 'CLIENT_UI_ERROR');
    expect(emitEvent).toHaveBeenCalledWith(
      'error',
      'Client UI crash on /personagem: TypeError:[REDACTED_EMAIL]: Crash with [REDACTED_EMAIL]',
      expect.objectContaining({ errorCode: 'CLIENT_UI_ERROR' }),
    );
  });

  it('records world performance RUM sessions without PII', () => {
    const recordWorldPerfSession = jest.fn();
    const service = new TelemetryIngestionService(
      new StructuredLoggerService(),
      { recordWorldPerfSession } as unknown as TelemetryMetricsPort,
    );

    const summary = {
      route: '/mundo/explorar',
      tier: 'BALANCED' as const,
      profile: 'P2' as const,
      coresBucket: '4' as const,
      memoryBucketGb: '8' as const,
      durationSec: 60,
      fpsAvg: 52,
      frameTimeP95Ms: 24,
      frameTimeP99Ms: 36,
      framesOver33Ms: 8,
      framesOver50Ms: 2,
      longTasksCount: 1,
      traceId: 'e'.repeat(32),
    };
    const ack = service.ingestWorldPerfSession(summary, null);

    expect(ack).toEqual({
      accepted: true,
      count: 1,
      correlationId: 'e'.repeat(32),
    });
    expect(recordWorldPerfSession).toHaveBeenCalledWith(summary);
  });
});
