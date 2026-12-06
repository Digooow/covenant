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

  it('forwards sanitized client UI crashes to metrics and structured logger', () => {
    const recordUnhandledError = jest.fn();
    const service = new TelemetryIngestionService(
      new StructuredLoggerService(),
      { recordUnhandledError } as unknown as TelemetryMetricsPort,
    );

    const ack = service.ingestClientError(
      {
        name: 'TypeError',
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
  });
});
