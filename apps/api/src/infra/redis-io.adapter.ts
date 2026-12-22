import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import type { ApiEnvConfig } from '../config/env.schema';
import {
  WEBSOCKET_EDGE_POLICY,
  type WebSocketEdgePolicy,
} from '../modules/world/websocket-edge-policy';
import { ConfiguredIoAdapter } from './configured-io.adapter';

/**
 * Adaptador Redis do socket.io: com mais de uma réplica da API, um `emit` para
 * a sala `map:<id>` chega aos jogadores conectados em qualquer réplica.
 * Liga só com `WS_REDIS_ADAPTER=true`, porque cada broadcast vira um PUBLISH
 * no Redis e o subscriber fica com uma conexão sempre aberta.
 */
export class RedisIoAdapter extends ConfiguredIoAdapter {
  private adapterFactory?: ReturnType<typeof createAdapter>;
  private clients: readonly Redis[] = [];

  constructor(
    app: INestApplication,
    edgePolicy: WebSocketEdgePolicy,
    private readonly redisUrl: string,
    private readonly createClient: (url: string) => Redis = createPubSubClient,
  ) {
    super(app, edgePolicy);
  }

  async connectToRedis(): Promise<void> {
    const pubClient = this.createClient(this.redisUrl);
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    this.clients = [pubClient, subClient];
    this.adapterFactory = createAdapter(pubClient, subClient);
  }

  override createIOServer(
    port: number | undefined,
    options?: ServerOptions,
  ): Server {
    const server = super.createIOServer(port, options);
    if (this.adapterFactory) {
      server.adapter(this.adapterFactory);
    }
    return server;
  }

  override async dispose(): Promise<void> {
    await super.dispose();
    await Promise.all(this.clients.map((client) => client.quit()));
    this.clients = [];
  }
}

function createPubSubClient(url: string): Redis {
  return new Redis(url, {
    lazyConnect: true,
    ...(url.startsWith('rediss://') ? { tls: {} } : {}),
  });
}

export async function useWebSocketAdapter(
  app: INestApplication,
): Promise<boolean> {
  const config = app.get<ConfigService<ApiEnvConfig, true>>(ConfigService);
  const edgePolicy = app.get<WebSocketEdgePolicy>(WEBSOCKET_EDGE_POLICY);
  if (!config.get('WS_REDIS_ADAPTER', { infer: true })) {
    app.useWebSocketAdapter(new ConfiguredIoAdapter(app, edgePolicy));
    return false;
  }
  const adapter = new RedisIoAdapter(
    app,
    edgePolicy,
    config.get('REDIS_URL', { infer: true }),
  );
  await adapter.connectToRedis();
  app.useWebSocketAdapter(adapter);
  return true;
}
