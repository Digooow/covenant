import {
  WORLD_SYNC_ERROR_CODES,
  WORLD_SYNC_SOCKET_EVENTS,
  formatUnknownError,
} from '@covenant/shared';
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

export function logWorldSyncHandlerFailure(
  logger: Pick<StructuredLoggerService, 'emitEvent'>,
  event: string,
  error: unknown,
): void {
  logger.emitEvent(
    'error',
    `Falha no handler "${event}" do world-sync: ${formatUnknownError(error)}`,
    {
      context: 'WorldSyncGateway',
      errorCode: 'WORLD_SYNC_HANDLER_FAILED',
    },
  );
}

export async function runGuardedWorldEvent(
  logger: Pick<StructuredLoggerService, 'emitEvent'>,
  client: { emit: (event: string, payload: unknown) => unknown },
  event: string,
  action: () => Promise<void>,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    logWorldSyncHandlerFailure(logger, event, error);
    client.emit(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, {
      code: WORLD_SYNC_ERROR_CODES.SYNC_UNAVAILABLE,
    });
  }
}

export interface WorldSocketActor {
  readonly connectionId: string;
  readonly accountId: string;
}

export interface ResolveWorldActionActorParams {
  readonly client: {
    readonly id: string;
    readonly data: { readonly account?: WorldSocketIdentity };
  };
  readonly limiter: { tryConsume(key: string, nowMs: number): boolean };
  readonly onUnauthenticated: () => void;
  readonly onRateLimited: () => void;
  readonly nowMs?: number;
}

export function resolveWorldActionActor(
  params: ResolveWorldActionActorParams,
): WorldSocketActor | null {
  const account = params.client.data.account;
  if (!account) {
    params.onUnauthenticated();
    return null;
  }
  if (
    !params.limiter.tryConsume(params.client.id, params.nowMs ?? Date.now())
  ) {
    params.onRateLimited();
    return null;
  }
  return { connectionId: params.client.id, accountId: account.accountId };
}

export interface RunGuardedSocketActionParams {
  readonly logger: Pick<StructuredLoggerService, 'emitEvent'>;
  readonly context: string;
  readonly errorCode: string;
  readonly label: string;
  readonly event: string;
  readonly action: () => Promise<void>;
  readonly onFailure: () => void;
}

export async function runGuardedSocketAction(
  params: RunGuardedSocketActionParams,
): Promise<void> {
  try {
    await params.action();
  } catch (error) {
    params.logger.emitEvent(
      'error',
      `${params.label} handler "${params.event}" failed: ${formatUnknownError(error)}`,
      {
        context: params.context,
        errorCode: params.errorCode,
      },
    );
    params.onFailure();
  }
}
