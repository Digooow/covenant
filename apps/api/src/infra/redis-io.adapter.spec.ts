import type { INestApplication } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import type Redis from 'ioredis';
import { Adapter } from 'socket.io-adapter';
import type { WebSocketEdgePolicy } from '../modules/world/websocket-edge-policy';
import { ConfiguredIoAdapter } from './configured-io.adapter';
import { RedisIoAdapter, useWebSocketAdapter } from './redis-io.adapter';

const EDGE_POLICY: WebSocketEdgePolicy = {
  trustProxy: 0,
  allowedOrigins: ['https://covenant.pages.dev'],
  allowMissingOrigin: false,
  originSecret: '',
};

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
  const useWebSocketAdapterSpy = jest.fn();
  const app = {
    get: jest.fn((token: unknown) => {
      if (typeof token === 'symbol') {
        return EDGE_POLICY;
      }
      return {
        get: (key: string) =>
          key === 'WS_REDIS_ADAPTER' ? adapterEnabled : 'redis://redis:6379',
      };
    }),
    useWebSocketAdapter: useWebSocketAdapterSpy,
  } as unknown as INestApplication;
  return { app, useWebSocketAdapterSpy };
}

describe('RedisIoAdapter (socket.io com várias réplicas)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('conecta pub e sub e aplica o adaptador Redis em cada servidor socket.io', async () => {
    const pub = createFakeClient();
    const adapter = new RedisIoAdapter(
      undefined as unknown as INestApplication,
      EDGE_POLICY,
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
      EDGE_POLICY,
      'redis://redis:6379',
    );

    const server = adapter.createIOServer(undefined);

    expect(server.of('/').adapter).not.toBeInstanceOf(FakeRedisAdapter);
  });

  it('instala ConfiguredIoAdapter sem Redis e RedisIoAdapter com WS_REDIS_ADAPTER=true', async () => {
    const off = createApp(false);
    await expect(useWebSocketAdapter(off.app)).resolves.toBe(false);
    expect(off.useWebSocketAdapterSpy).toHaveBeenCalledWith(
      expect.any(ConfiguredIoAdapter),
    );
    expect(off.useWebSocketAdapterSpy).not.toHaveBeenCalledWith(
      expect.any(RedisIoAdapter),
    );

    const on = createApp(true);
    await expect(useWebSocketAdapter(on.app)).resolves.toBe(true);
    expect(on.useWebSocketAdapterSpy).toHaveBeenCalledWith(
      expect.any(RedisIoAdapter),
    );
    expect(createAdapter).toHaveBeenCalledTimes(1);
  });
});
