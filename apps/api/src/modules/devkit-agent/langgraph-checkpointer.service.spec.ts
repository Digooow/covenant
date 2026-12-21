import { ConfigService } from '@nestjs/config';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { LangGraphCheckpointerService } from './langgraph-checkpointer.service';

function makeConfig(overrides: Partial<Record<keyof ApiEnvConfig, unknown>>) {
  const values: Record<string, unknown> = {
    LANGGRAPH_CHECKPOINTER: 'postgres',
    LANGGRAPH_AUTO_SETUP: 'auto',
    NODE_ENV: 'production',
    DATABASE_URL_UNPOOLED: 'postgresql://local:local@127.0.0.1:5432/covenant',
    DATABASE_URL: 'postgresql://local:local@127.0.0.1:5432/covenant',
    ...overrides,
  };
  return {
    get: jest.fn((key: keyof ApiEnvConfig) => values[key]),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('LangGraphCheckpointerService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('skips implicit DDL setup() in production when LANGGRAPH_AUTO_SETUP=auto', async () => {
    const setup = jest.fn().mockResolvedValue(undefined);
    const end = jest.fn().mockResolvedValue(undefined);
    jest.spyOn(PostgresSaver, 'fromConnString').mockReturnValue({
      setup,
      end,
    } as unknown as PostgresSaver);
    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
    } as unknown as StructuredLoggerService;

    const service = new LangGraphCheckpointerService(makeConfig({}), logger);
    await service.getCheckpointer();
    expect(setup).not.toHaveBeenCalled();
    await service.onModuleDestroy();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('runs setup() explicitly outside production when LANGGRAPH_AUTO_SETUP=auto', async () => {
    const setup = jest.fn().mockResolvedValue(undefined);
    const end = jest.fn().mockResolvedValue(undefined);
    jest.spyOn(PostgresSaver, 'fromConnString').mockReturnValue({
      setup,
      end,
    } as unknown as PostgresSaver);
    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
    } as unknown as StructuredLoggerService;

    const service = new LangGraphCheckpointerService(
      makeConfig({ NODE_ENV: 'development' }),
      logger,
    );
    await service.getCheckpointer();
    expect(setup).toHaveBeenCalledTimes(1);
    await service.onModuleDestroy();
  });
});
