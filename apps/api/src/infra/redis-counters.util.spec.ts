import type Redis from 'ioredis';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import {
  acquireIdempotencyLease,
  commitIdempotencyDone,
  evalIncrementByWithTtl,
  evalIncrementWithTtl,
  evalThrottle,
  idempotencyLeaseKey,
  idempotencyLockKey,
  traceRedisOperation,
} from './redis-counters.util';

function clientReturning(value: unknown) {
  const evalMock = jest.fn().mockResolvedValue(value);
  return { client: { eval: evalMock } as unknown as Redis, evalMock };
}

describe('redis-counters.util', () => {
  it('monta a chave de idempotência por grupo e evento', () => {
    expect(idempotencyLockKey('grp', 'evt')).toBe('idemp:grp:evt');
    expect(idempotencyLeaseKey('grp', 'evt')).toBe('idemp:lease:grp:evt');
  });

  it('adquire o lease com Lua sobre as chaves concluído e lease', async () => {
    const granted = clientReturning(1);
    await expect(
      acquireIdempotencyLease(granted.client, 'grp', 'evt', 0),
    ).resolves.toBe(true);
    expect(granted.evalMock).toHaveBeenCalledWith(
      expect.stringContaining("'NX'"),
      2,
      'idemp:grp:evt',
      'idemp:lease:grp:evt',
      '1',
    );
    const denied = clientReturning(0);
    await expect(
      acquireIdempotencyLease(denied.client, 'grp', 'evt', 120),
    ).resolves.toBe(false);
  });

  it('grava o marcador concluído e apaga o lease numa transação', async () => {
    const pipeline = {
      set: jest.fn(),
      del: jest.fn(),
      exec: jest.fn().mockResolvedValue([
        [null, 'OK'],
        [null, 1],
      ]),
    };
    const client = { multi: jest.fn(() => pipeline) } as unknown as Redis;

    await commitIdempotencyDone(client, 'grp', 'evt');

    expect(pipeline.set).toHaveBeenCalledWith(
      'idemp:grp:evt',
      '1',
      'EX',
      86_400,
    );
    expect(pipeline.del).toHaveBeenCalledWith('idemp:lease:grp:evt');
    pipeline.exec.mockResolvedValueOnce([[new Error('falhou'), null]]);
    await expect(commitIdempotencyDone(client, 'grp', 'evt')).rejects.toThrow(
      'falhou',
    );
  });

  it('executa direto sem telemetria e com span quando há telemetria', async () => {
    await expect(
      traceRedisOperation(undefined, 'get', () => Promise.resolve('ok')),
    ).resolves.toBe('ok');
    const withSpan = jest.fn(
      (_name: string, _attrs: unknown, fn: () => Promise<string>) => fn(),
    );
    const telemetry = { withSpan } as unknown as TelemetryMetricsPort;
    await expect(
      traceRedisOperation(telemetry, 'get', () => Promise.resolve('ok')),
    ).resolves.toBe('ok');
    expect(withSpan).toHaveBeenCalledWith(
      'redis.get',
      { 'db.system': 'redis', 'db.operation.name': 'get' },
      expect.any(Function),
    );
  });

  it('garante TTL mínimo de 1s nos contadores e usa o padrão quando o Lua não responde', async () => {
    const incr = clientReturning(null);
    await expect(evalIncrementWithTtl(incr.client, 'k', 0)).resolves.toBe(1);
    expect(incr.evalMock).toHaveBeenCalledWith(expect.any(String), 1, 'k', '1');

    const incrBy = clientReturning(null);
    await expect(
      evalIncrementByWithTtl(incrBy.client, 'k', 5, -3),
    ).resolves.toBe(5);
    expect(incrBy.evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'k',
      '5',
      '1',
    );
  });

  it('chama o throttle com as chaves rl:hits/rl:block e limites saneados', async () => {
    const throttle = clientReturning([3, 900, 0, 0]);
    await evalThrottle(throttle.client, {
      key: 'login:ip',
      ttlMs: 10,
      limit: 5,
      blockDurationMs: -1,
    });
    expect(throttle.evalMock).toHaveBeenCalledWith(
      expect.any(String),
      2,
      'rl:hits:login:ip',
      'rl:block:login:ip',
      '1000',
      '5',
      '0',
    );
  });
});
