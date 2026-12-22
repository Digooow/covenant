import { WORLD_SYNC_ERROR_CODES, formatUnknownError } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSocketIdentity } from './world-socket-session.resolver';

export interface WorldSyncHandshakeSocket {
  readonly data: { account?: WorldSocketIdentity };
}

export type WorldSyncHandshakeNext = (err?: Error) => void;

/**
 * Middleware do handshake: sessão ausente/inválida vira `UNAUTHENTICATED`;
 * erro de infraestrutura (Redis/Postgres) vira `SYNC_UNAVAILABLE`, para o
 * cliente tentar de novo sem achar que a sessão caiu.
 */
export function createWorldSyncHandshakeMiddleware<
  TSocket extends WorldSyncHandshakeSocket,
>(params: {
  readonly authenticate: (
    socket: TSocket,
  ) => Promise<WorldSocketIdentity | null>;
  readonly onInfraError: (error: unknown) => void;
}): (socket: TSocket, next: WorldSyncHandshakeNext) => void {
  return (socket, next) => {
    void params
      .authenticate(socket)
      .then((account) => {
        if (!account) {
          next(new Error(WORLD_SYNC_ERROR_CODES.UNAUTHENTICATED));
          return;
        }
        socket.data.account = account;
        next();
      })
      .catch((error: unknown) => {
        params.onInfraError(error);
        next(new Error(WORLD_SYNC_ERROR_CODES.SYNC_UNAVAILABLE));
      });
  };
}

export function logWorldSyncHandshakeFailure(
  logger: Pick<StructuredLoggerService, 'emitEvent'>,
  error: unknown,
): void {
  logger.emitEvent(
    'warn',
    `Handshake do world-sync indisponível: ${formatUnknownError(error)}`,
    {
      context: 'WorldSyncGateway',
      errorCode: 'WORLD_SYNC_HANDSHAKE_UNAVAILABLE',
    },
  );
}
