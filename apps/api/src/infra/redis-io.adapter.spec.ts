import type { INestApplication } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import type Redis from 'ioredis';
import { Adapter } from 'socket.io-adapter';
import {
  RedisIoAdapter,
  useRedisIoAdapterWhenEnabled,
} from './redis-io.adapter';

class FakeRedisAdapter extends Adapter {}

jest.mock('@socket.io/redis-adapter', () => ({
  createAdapter: jest.fn(() => FakeRedisAdapter),
}));

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn(() => createFakeClient()),
}));

function createFakeClient(): Redis {
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    quit: jest.fn().mockResolvedValue('OK'),
    duplicate: jest.fn(() => createFakeClient()),
  };
  return client as unknown as Redis;
}

function createApp(adapterEnabled: boolean) {
  const useWebSocketAdapter = jest.fn();
  const app = {
    get: jest.fn(() => ({
      get: (key: string) =>
        key === 'WS_REDIS_ADAPTER' ? adapterEnabled : 'redis://redis:6379',
    })),
    useWebSocketAdapter,
  } as unknown as INestApplication;
  return { app, useWebSocketAdapter };
}

describe('RedisIoAdapter (socket.io com várias réplicas)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('conecta pub e sub e aplica o adaptador Redis em cada servidor socket.io', async () => {
    const pub = createFakeClient();
    const adapter = new RedisIoAdapter(
      undefined as unknown as INestApplication,
      'redis://redis:6379',
      () => pub,
    );

    await adapter.connectToRedis();
    const server = adapter.createIOServer(undefined);

    expect(pub.connect).toHaveBeenCalledTimes(1);
    expect(pub.duplicate).toHaveBeenCalledTimes(1);
    expect(createAdapter).toHaveBeenCalledWith(pub, expect.anything());
    expect(server.of('/ws/world-sync').adapter).toBeInstanceOf(
      FakeRedisAdapter,
    );

    await adapter.dispose();
    expect(pub.quit).toHaveBeenCalledTimes(1);
  });

  it('mantém o adaptador em memória quando não conectou ao Redis', () => {
    const adapter = new RedisIoAdapter(
      undefined as unknown as INestApplication,
      'redis://redis:6379',
    );

    const server = adapter.createIOServer(undefined);

    expect(server.of('/').adapter).not.toBeInstanceOf(FakeRedisAdapter);
  });

  it('só troca o adaptador do app com WS_REDIS_ADAPTER=true', async () => {
    const off = createApp(false);
    await expect(useRedisIoAdapterWhenEnabled(off.app)).resolves.toBe(false);
    expect(off.useWebSocketAdapter).not.toHaveBeenCalled();

    const on = createApp(true);
    await expect(useRedisIoAdapterWhenEnabled(on.app)).resolves.toBe(true);
    expect(on.useWebSocketAdapter).toHaveBeenCalledWith(
      expect.any(RedisIoAdapter),
    );
    expect(createAdapter).toHaveBeenCalledTimes(1);
  });
});
