import type { IncomingMessage } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';
import {
  ORIGIN_SECRET_HEADER,
  hasValidOriginSecret,
} from '../common/security/origin-lock.util';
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
      allowRequest: (
        request: IncomingMessage,
        callback: (err: string | null | undefined, success: boolean) => void,
      ) => {
        callback(
          null,
          hasValidOriginSecret(
            request.headers[ORIGIN_SECRET_HEADER],
            this.edgePolicy.originSecret,
          ),
        );
      },
    }) as Server;
  }
}
