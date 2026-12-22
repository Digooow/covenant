import type { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';
import {
  type WebSocketEdgePolicy,
  isAllowedWebSocketOrigin,
} from '../modules/world/websocket-edge-policy';

/**
 * Aplica a política de CORS dos WebSockets a partir do ConfigService (sem ler
 * `process.env` no decorator estático de cada gateway).
 */
export class ConfiguredIoAdapter extends IoAdapter {
  constructor(
    app: INestApplication,
    private readonly edgePolicy: WebSocketEdgePolicy,
  ) {
    super(app);
  }

  override createIOServer(
    port: number | undefined,
    options?: ServerOptions,
  ): Server {
    return super.createIOServer(port, {
      ...options,
      cors: {
        origin: (
          origin: string | undefined,
          callback: (err: Error | null, allow?: boolean) => void,
        ) => {
          callback(null, isAllowedWebSocketOrigin(origin, this.edgePolicy));
        },
        credentials: true,
      },
    }) as Server;
  }
}
