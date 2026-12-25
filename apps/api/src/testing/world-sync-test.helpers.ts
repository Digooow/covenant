import type { Server } from 'socket.io';
import type { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import { SessionRevocationNotifier } from '../modules/auth/session-revocation.notifier';
import type { WebSocketEdgePolicy } from '../modules/world/websocket-edge-policy';
import type { WorldSocketSessionResolver } from '../modules/world/world-socket-session.resolver';
import {
  WorldSyncGateway,
  type WorldSyncSocket,
} from '../modules/world/world-sync.gateway';
import type { WorldSyncService } from '../modules/world/world-sync.service';

const DEFAULT_EDGE_POLICY: WebSocketEdgePolicy = {
  trustProxy: 0,
  allowedOrigins: ['http://localhost:4200'],
  allowMissingOrigin: true,
  originSecret: '',
};

export const ACCOUNT = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
  role: 'PLAYER' as const,
  familyId: 'family-1',
};

export function createSocket(headers: Record<string, string | undefined>) {
  const roomEmit = jest.fn();
  const socket = {
    id: 'socket-1',
    connected: true,
    data: {} as Record<string, unknown>,
    handshake: { address: '127.0.0.1', headers },
    emit: jest.fn(),
    disconnect: jest.fn(),
    join: jest.fn().mockResolvedValue(undefined),
    leave: jest.fn().mockResolvedValue(undefined),
    to: jest.fn().mockReturnValue({ emit: roomEmit }),
  };
  return { socket, roomEmit, typed: socket as unknown as WorldSyncSocket };
}

export function createGateway(account: typeof ACCOUNT | null) {
  const resolver = { resolve: jest.fn().mockResolvedValue(account) };
  const sync = {
    join: jest.fn().mockResolvedValue({
      snapshot: { mapId: 'porto-alvor', serverTimeMs: 1, avatars: [] },
      left: null,
      spawn: {
        mapId: 'porto-alvor',
        position: { x: 2, y: 0, z: 3 },
        restored: true,
      },
      initialState: {
        accountId: ACCOUNT.accountId,
        username: ACCOUNT.username,
        mapId: 'porto-alvor',
        seq: 0,
        position: { x: 2, y: 0, z: 3 },
        yawRad: 0,
        locomotion: 'idle',
        serverTimeMs: 1,
      },
    }),
    move: jest.fn(),
    teleport: jest.fn(),
    updateAppearance: jest.fn(),
    leave: jest.fn().mockResolvedValue({
      accountId: ACCOUNT.accountId,
      mapId: 'porto-alvor',
    }),
  };
  const revocations = new SessionRevocationNotifier();
  const logger = { emitEvent: jest.fn() };
  const gateway = new WorldSyncGateway(
    resolver as unknown as WorldSocketSessionResolver,
    sync as unknown as WorldSyncService,
    revocations,
    logger as unknown as StructuredLoggerService,
    DEFAULT_EDGE_POLICY,
  );
  const serverEmit = jest.fn();
  const disconnectSockets = jest.fn();
  const except = jest.fn().mockReturnValue({ disconnectSockets });
  const roomIn = jest.fn().mockReturnValue({ disconnectSockets, except });
  gateway.server = {
    to: jest.fn().mockReturnValue({ emit: serverEmit }),
    in: roomIn,
    use: jest.fn(),
  } as unknown as Server;
  return {
    gateway,
    resolver,
    sync,
    logger,
    serverEmit,
    revocations,
    roomIn,
    except,
    disconnectSockets,
  };
}
