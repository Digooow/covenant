import { WORLD_BUILDING_SOCKET_EVENTS } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncSocket } from '../world/world-sync.gateway';
import {
  BUILD_RATE_LIMIT_MAX_ACTIONS,
  WorldBuildingGateway,
} from './world-building.gateway';
import type { WorldBuildingService } from './world-building.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const NOW_MS = 1_700_000_000_000;

function createSocket(
  options: {
    id?: string;
    authenticated?: boolean;
    role?: 'ADMIN' | 'PLAYER';
  } = {},
) {
  const authenticated = options.authenticated ?? true;
  return {
    id: options.id ?? 'socket-b-1',
    data: authenticated
      ? {
          account: {
            accountId: ACCOUNT_ID,
            username: 'builder',
            role: options.role ?? 'PLAYER',
            familyId: 'fam-1',
          },
          mapId: 'atlas' as const,
        }
      : {},
    emit: jest.fn(),
  };
}

function createHarness() {
  const building = {
    place: jest.fn().mockResolvedValue({
      kind: 'ok',
      event: {
        action: 'placed',
        mapId: 'atlas',
        placementId: 'pl-1',
        serverTimeMs: NOW_MS,
      },
    }),
    move: jest.fn().mockResolvedValue({
      kind: 'ok',
      event: {
        action: 'moved',
        mapId: 'atlas',
        placementId: 'pl-1',
        serverTimeMs: NOW_MS,
      },
    }),
    remove: jest.fn().mockResolvedValue({
      kind: 'ok',
      event: {
        action: 'removed',
        mapId: 'atlas',
        placementId: 'pl-1',
        serverTimeMs: NOW_MS,
      },
    }),
  };
  const logger = { emitEvent: jest.fn() };
  const roomEmit = jest.fn();
  const gateway = new WorldBuildingGateway(
    building as unknown as WorldBuildingService,
    logger as unknown as StructuredLoggerService,
  );
  gateway.server = {
    to: jest.fn(() => ({ emit: roomEmit })),
  } as unknown as WorldBuildingGateway['server'];
  return { building, logger, gateway, roomEmit };
}

const asSocket = (socket: ReturnType<typeof createSocket>) =>
  socket as unknown as WorldSyncSocket;

const validPlaceBody = {
  mapId: 'atlas',
  mode: 'player',
  blueprintId: 'casa_basica',
  snapMode: 'hex',
  position: { x: 2, y: 1, z: 3 },
  yawRad: 0,
};

describe('WorldBuildingGateway', () => {
  it('repassa ações válidas e publica build:state na sala do mapa', async () => {
    const { building, gateway, roomEmit } = createHarness();
    const socket = createSocket({ role: 'ADMIN' });

    await gateway.handlePlace(asSocket(socket), validPlaceBody);
    expect(building.place).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: socket.id,
        accountId: ACCOUNT_ID,
        role: 'ADMIN',
      }),
      validPlaceBody,
      expect.any(Number),
    );
    expect(roomEmit).toHaveBeenCalledWith(
      WORLD_BUILDING_SOCKET_EVENTS.STATE,
      expect.objectContaining({ action: 'placed', placementId: 'pl-1' }),
    );
  });

  it('rejeita socket não autenticado e payload com campo extra (.strict())', async () => {
    const { building, gateway } = createHarness();
    const anon = createSocket({ authenticated: false });
    await gateway.handlePlace(asSocket(anon), validPlaceBody);
    expect(building.place).not.toHaveBeenCalled();
    expect(anon.emit).toHaveBeenCalledWith(
      WORLD_BUILDING_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ reason: 'invalid_request' }),
    );

    const socket = createSocket();
    await gateway.handlePlace(asSocket(socket), {
      ...validPlaceBody,
      injectedField: true,
    });
    expect(building.place).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_BUILDING_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ reason: 'invalid_request' }),
    );
  });

  it('aplica rate limit de 6 ações / 10 s e libera ao desconectar', async () => {
    const { building, gateway } = createHarness();
    const socket = createSocket();

    for (let i = 0; i < BUILD_RATE_LIMIT_MAX_ACTIONS; i += 1) {
      await gateway.handleRemove(asSocket(socket), {
        mapId: 'atlas',
        placementId: 'pl-1',
        mode: 'player',
      });
    }
    expect(building.remove).toHaveBeenCalledTimes(BUILD_RATE_LIMIT_MAX_ACTIONS);

    await gateway.handleRemove(asSocket(socket), {
      mapId: 'atlas',
      placementId: 'pl-1',
      mode: 'player',
    });
    expect(building.remove).toHaveBeenCalledTimes(BUILD_RATE_LIMIT_MAX_ACTIONS);
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_BUILDING_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ reason: 'rate_limited' }),
    );

    gateway.handleDisconnect(asSocket(socket));
    await gateway.handleMove(asSocket(socket), {
      mapId: 'atlas',
      placementId: 'pl-1',
      mode: 'player',
      snapMode: 'free',
      position: { x: 1, y: 0, z: 1 },
      yawRad: 0,
    });
    expect(building.move).toHaveBeenCalledTimes(1);
  });

  it('registra erro estruturado e emite unavailable quando o serviço lança exceção', async () => {
    const { building, gateway, logger } = createHarness();
    building.place.mockRejectedValueOnce(new Error('redis unavailable'));
    const socket = createSocket();

    await gateway.handlePlace(asSocket(socket), validPlaceBody);
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('redis unavailable'),
      expect.objectContaining({
        context: 'WorldBuildingGateway',
        errorCode: 'WORLD_BUILD_GATEWAY_HANDLER_FAILED',
      }),
    );
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_BUILDING_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ reason: 'unavailable' }),
    );
  });
});
