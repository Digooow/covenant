import type {
  ClientErrorReport,
  ClientRumBatch,
  WorldPerfSessionSummary,
} from '@covenant/shared';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ClientTelemetryController } from './client-telemetry.controller';
import type { TelemetryIngestionService } from './telemetry-ingestion.service';

describe('ClientTelemetryController', () => {
  function setup() {
    const ingestion = {
      ingestRumBatch: jest.fn().mockReturnValue({ accepted: 1 }),
      ingestWorldPerfSession: jest.fn().mockReturnValue({ accepted: 1 }),
      ingestClientError: jest.fn().mockReturnValue({ accepted: 1 }),
    } as unknown as jest.Mocked<TelemetryIngestionService>;
    return {
      ingestion,
      controller: new ClientTelemetryController(ingestion),
    };
  }

  it('forwards RUM, world-perf, and client-error payloads with correlation and trace ids', () => {
    const { ingestion, controller } = setup();
    const req = {
      correlationId: 'corr-123',
      traceId: '0123456789abcdef0123456789abcdef',
    } as RequestWithTrace;

    const rumBody = { samples: [] } as unknown as ClientRumBatch;
    const worldPerfBody = {
      mapId: 'porto-alvor',
    } as unknown as WorldPerfSessionSummary;
    const errorBody = {
      name: 'TypeError',
      message: 'boom',
    } as unknown as ClientErrorReport;

    expect(controller.ingestRum(rumBody, req)).toEqual({ accepted: 1 });
    expect(ingestion.ingestRumBatch).toHaveBeenCalledWith(rumBody, 'corr-123');

    expect(controller.ingestWorldPerf(worldPerfBody, req)).toEqual({
      accepted: 1,
    });
    expect(ingestion.ingestWorldPerfSession).toHaveBeenCalledWith(
      worldPerfBody,
      'corr-123',
    );

    expect(controller.ingestClientError(errorBody, req)).toEqual({
      accepted: 1,
    });
    expect(ingestion.ingestClientError).toHaveBeenCalledWith(
      errorBody,
      'corr-123',
      '0123456789abcdef0123456789abcdef',
    );
  });

  it('passes null metadata when request trace headers are absent', () => {
    const { ingestion, controller } = setup();
    const req = {} as RequestWithTrace;
    const errorBody = {
      name: 'Error',
      message: 'oops',
    } as unknown as ClientErrorReport;

    controller.ingestClientError(errorBody, req);
    expect(ingestion.ingestClientError).toHaveBeenCalledWith(
      errorBody,
      null,
      null,
    );
  });
});
