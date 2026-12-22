import type { ConfigService } from '@nestjs/config';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../config/env.schema';
import { RedisService } from './redis.service';

const pipeline = {
  sadd: jest.fn(),
  expire: jest.fn(),
  exec: jest.fn(),
};

const fakeClient = {
  status: 'ready',
  on: jest.fn(),
  get: jest.fn(),
  set: jest.fn(),
  smembers: jest.fn(),
  srem: jest.fn(),
  eval: jest.fn(),
  multi: jest.fn(() => pipeline),
};

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn(() => fakeClient),
}));

function createService(telemetry?: TelemetryMetricsPort): RedisService {
  const config = {
    get: jest.fn(() => 'redis://redis:6379'),
  } as unknown as ConfigService<ApiEnvConfig, true>;
  return new RedisService(config, telemetry);
}

function createTelemetry(): {
  readonly telemetry: TelemetryMetricsPort;
  readonly spanNames: () => string[];
} {
  const withSpan = jest.fn(
    (_name: string, _attrs: unknown, fn: () => Promise<unknown>) => fn(),
  );
  return {
    telemetry: { withSpan } as unknown as TelemetryMetricsPort,
    spanNames: () => withSpan.mock.calls.map(([name]) => name),
  };
}

describe('RedisService — erros da transação de conjunto', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('propaga a falha do SADD que o exec() devolve sem rejeitar', async () => {
    const wrongType = new Error('WRONGTYPE Operation against a key');
    pipeline.exec.mockResolvedValueOnce([
      [wrongType, null],
      [null, 1],
    ]);

    await expect(
      createService().addToSetWithTtl('sessions:acc-1', 'sid-1', 900),
    ).rejects.toBe(wrongType);
  });

  it('falha quando a transação volta abortada (null)', async () => {
    pipeline.exec.mockResolvedValueOnce(null);

    await expect(
      createService().addToSetWithTtl('sessions:acc-1', 'sid-1', 900),
    ).rejects.toThrow('Transação Redis abortada (sadd_expire).');
  });

  it('resolve quando os dois comandos deram certo', async () => {
    pipeline.exec.mockResolvedValueOnce([
      [null, 1],
      [null, 1],
    ]);

    await expect(
      createService().addToSetWithTtl('sessions:acc-1', 'sid-1', 900),
    ).resolves.toBeUndefined();
  });
});

describe('RedisService — spans de telemetria', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registra span para conjuntos, JSON, lock e throttle', async () => {
    const { telemetry, spanNames } = createTelemetry();
    const service = createService(telemetry);
    pipeline.exec.mockResolvedValueOnce([
      [null, 1],
      [null, 1],
    ]);
    fakeClient.get.mockResolvedValueOnce('{"a":1}');
    fakeClient.set.mockResolvedValue('OK');
    fakeClient.smembers.mockResolvedValueOnce([]);
    fakeClient.eval
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce([1, 60, 0, 0]);

    await service.addToSetWithTtl('s', 'm', 60);
    await service.getSetMembers('s');
    await service.removeSetMembers('s', 'm');
    await expect(service.getJson('j')).resolves.toEqual({ a: 1 });
    await service.setJsonEx('j', 60, { a: 1 });
    await expect(service.acquireIdempotencyLock('g', 'e')).resolves.toBe(true);
    await service.incrementThrottle('ip:1', 60000, 10, 0);

    expect(spanNames()).toEqual([
      'redis.multi.sadd_expire',
      'redis.smembers',
      'redis.srem',
      'redis.get',
      'redis.setex',
      'redis.eval.idempotency_acquire',
      'redis.eval.throttle',
    ]);
  });
});
