import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../config/env.schema';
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

function createConfig(
  nodeEnv: ApiEnvConfig['NODE_ENV'],
  queryTelemetry = false,
): ConfigService<ApiEnvConfig, true> {
  return {
    get: (key: keyof ApiEnvConfig) =>
      key === 'NODE_ENV' ? nodeEnv : queryTelemetry,
  } as ConfigService<ApiEnvConfig, true>;
}

function createService(
  config: ConfigService<ApiEnvConfig, true>,
  telemetry?: TelemetryMetricsPort,
): PrismaService {
  return new PrismaService(config, telemetry);
}

describe('PrismaService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('records every query duration in telemetry outside production', () => {
    const { listeners } = captureQueryListener();
    const telemetry = { recordDatabaseQuery: jest.fn() };

    createService(
      createConfig('test'),
      telemetry as unknown as TelemetryMetricsPort,
    );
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
    const quiet = captureQueryListener();
    createService(createConfig('production', false));
    expect(quiet.listeners).toHaveLength(0);
    quiet.restore();

    const flagged = captureQueryListener();
    createService(createConfig('production', true));
    expect(flagged.listeners).toHaveLength(1);
  });

  it('connects on module init and disconnects on module destroy', async () => {
    const connect = jest
      .spyOn(PrismaClient.prototype, '$connect')
      .mockResolvedValue(undefined);
    const disconnect = jest
      .spyOn(PrismaClient.prototype, '$disconnect')
      .mockResolvedValue(undefined);
    const service = new PrismaService(createConfig('production'));

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(connect).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
