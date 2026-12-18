import { PrismaClient } from '@prisma/client';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import { PrismaService } from './prisma.service';

type QueryListener = (event: { target?: string; duration: number }) => void;

function captureQueryListener(): {
  readonly listeners: QueryListener[];
  readonly restore: () => void;
} {
  const listeners: QueryListener[] = [];
  const spy = jest.spyOn(PrismaClient.prototype, '$on').mockImplementation(((
    _event: string,
    listener: QueryListener,
  ) => {
    listeners.push(listener);
  }) as never);
  return { listeners, restore: () => spy.mockRestore() };
}

function createService(telemetry?: TelemetryMetricsPort): PrismaService {
  return new PrismaService(telemetry);
}

describe('PrismaService', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('records every query duration in telemetry outside production', () => {
    process.env['NODE_ENV'] = 'test';
    const { listeners } = captureQueryListener();
    const telemetry = { recordDatabaseQuery: jest.fn() };

    createService(telemetry as unknown as TelemetryMetricsPort);
    listeners[0]?.({ target: 'quaint::connector', duration: 12 });
    listeners[0]?.({ duration: 3 });

    expect(listeners).toHaveLength(1);
    expect(telemetry.recordDatabaseQuery).toHaveBeenNthCalledWith(
      1,
      'quaint::connector',
      12,
    );
    expect(telemetry.recordDatabaseQuery).toHaveBeenNthCalledWith(
      2,
      'prisma',
      3,
    );
  });

  it('does not listen to queries in production unless the flag asks for it', () => {
    process.env['NODE_ENV'] = 'production';
    delete process.env['PRISMA_QUERY_TELEMETRY'];
    const quiet = captureQueryListener();
    createService();
    expect(quiet.listeners).toHaveLength(0);
    quiet.restore();

    process.env['PRISMA_QUERY_TELEMETRY'] = 'true';
    const flagged = captureQueryListener();
    createService();
    expect(flagged.listeners).toHaveLength(1);
  });

  it('connects on module init and disconnects on module destroy', async () => {
    process.env['NODE_ENV'] = 'production';
    const connect = jest
      .spyOn(PrismaClient.prototype, '$connect')
      .mockResolvedValue(undefined);
    const disconnect = jest
      .spyOn(PrismaClient.prototype, '$disconnect')
      .mockResolvedValue(undefined);
    const service = new PrismaService();

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(connect).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
