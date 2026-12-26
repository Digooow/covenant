import { GATHER_SOCKET_EVENTS } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncSocket } from '../world/world-sync.gateway';
import { GatheringGateway } from './gathering.gateway';
import type { GatheringService } from './gathering.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const NODE_ID = 'g:0:0:0';

function createSocket(withAccount = true) {
  return {
    id: 'socket-g-1',
    data: withAccount
      ? { account: { accountId: ACCOUNT_ID }, mapId: 'atlas' as const }
      : {},
    emit: jest.fn(),
  };
}

function createHarness() {
  const gathering = {
    start: jest.fn().mockResolvedValue({
      kind: 'ok',
      value: {
        nodeId: NODE_ID,
        itemId: 'flor_campo',
        rarity: 'comum',
        startedAtMs: 0,
        endsAtMs: 2_000,
        durationMs: 2_000,
        staminaCost: 2,
      },
    }),
    complete: jest.fn().mockResolvedValue({
      kind: 'ok',
      value: {
        done: {
          nodeId: NODE_ID,
          itemId: 'flor_campo',
          quantity: 2,
          quality: 20,
          rarity: 'comum',
          respawnAtMs: 122_000,
          skillGains: [],
          inventoryVersion: 2,
        },
        resourceState: {
          nodeId: NODE_ID,
          regionKey: '0:0',
          available: false,
          respawnAtMs: 122_000,
        },
      },
    }),
    cancel: jest.fn().mockResolvedValue({ nodeId: NODE_ID, cancelled: true }),
  };
  const logger = { emitEvent: jest.fn() };
  const roomEmit = jest.fn();
  const gateway = new GatheringGateway(
    gathering as unknown as GatheringService,
    logger as unknown as StructuredLoggerService,
  );
  gateway.server = {
    to: jest.fn(() => ({ emit: roomEmit })),
  } as unknown as GatheringGateway['server'];
  return { gathering, logger, gateway, roomEmit };
}

const asSocket = (socket: ReturnType<typeof createSocket>) =>
  socket as unknown as WorldSyncSocket;

describe('GatheringGateway', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('inicia coleta, emite gather:progress e ao vencer o timer emite gather:done e resource:state na sala', async () => {
    jest.useFakeTimers();
    const { gathering, gateway, roomEmit } = createHarness();
    const socket = createSocket();

    await gateway.handleStart(asSocket(socket), {
      characterId: CHARACTER_ID,
      nodeId: NODE_ID,
    });
    expect(gathering.start).toHaveBeenCalledTimes(1);
    expect(socket.emit).toHaveBeenCalledWith(
      GATHER_SOCKET_EVENTS.PROGRESS,
      expect.objectContaining({ nodeId: NODE_ID, durationMs: 2_000 }),
    );

    await jest.advanceTimersByTimeAsync(2_000);
    expect(gathering.complete).toHaveBeenCalledTimes(1);
    expect(socket.emit).toHaveBeenCalledWith(
      GATHER_SOCKET_EVENTS.DONE,
      expect.objectContaining({ nodeId: NODE_ID, quantity: 2 }),
    );
    expect(roomEmit).toHaveBeenCalledWith(
      GATHER_SOCKET_EVENTS.RESOURCE_STATE,
      expect.objectContaining({ nodeId: NODE_ID, available: false }),
    );
  });

  it('cancela timer pendente ao receber gather:cancel ou disconnect', async () => {
    jest.useFakeTimers();
    const { gathering, gateway } = createHarness();
    const socket = createSocket();
    const body = { characterId: CHARACTER_ID, nodeId: NODE_ID };

    await gateway.handleStart(asSocket(socket), body);
    await gateway.handleCancel(asSocket(socket), body);
    await jest.advanceTimersByTimeAsync(3_000);
    expect(gathering.complete).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith(GATHER_SOCKET_EVENTS.CANCELLED, {
      nodeId: NODE_ID,
      cancelled: true,
    });

    await gateway.handleStart(asSocket(socket), body);
    gateway.handleDisconnect(asSocket(socket));
    await jest.advanceTimersByTimeAsync(3_000);
    expect(gathering.complete).not.toHaveBeenCalled();
  });

  it('aplica limite de 2 ações/s por socket e libera ao desconectar', async () => {
    const { gathering, gateway } = createHarness();
    const socket = createSocket();
    const body = { characterId: CHARACTER_ID, nodeId: NODE_ID };

    await gateway.handleStart(asSocket(socket), body);
    await gateway.handleStart(asSocket(socket), body);
    await gateway.handleStart(asSocket(socket), body);

    expect(gathering.start).toHaveBeenCalledTimes(2);
    expect(socket.emit).toHaveBeenLastCalledWith(
      GATHER_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'rate_limited' }),
    );

    gateway.handleDisconnect(asSocket(socket));
    await gateway.handleStart(asSocket(socket), body);
    expect(gathering.start).toHaveBeenCalledTimes(3);
  });

  it('rejeita socket sem sessão e payload inválido (.strict())', async () => {
    const { gathering, gateway } = createHarness();
    const anon = createSocket(false);
    const bad = createSocket();

    await gateway.handleStart(asSocket(anon), {
      characterId: CHARACTER_ID,
      nodeId: NODE_ID,
    });
    await gateway.handleStart(asSocket(bad), {
      characterId: CHARACTER_ID,
      nodeId: NODE_ID,
      extra: 1,
    });

    expect(gathering.start).not.toHaveBeenCalled();
    expect(anon.emit).toHaveBeenCalledWith(
      GATHER_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'unauthenticated' }),
    );
    expect(bad.emit).toHaveBeenCalledWith(
      GATHER_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'invalid_request' }),
    );
  });

  it('loga erro estruturado e responde unavailable se o serviço lançar exceção', async () => {
    const { gathering, logger, gateway } = createHarness();
    const socket = createSocket();
    gathering.start.mockRejectedValueOnce(new Error('redis down'));

    await gateway.handleStart(asSocket(socket), {
      characterId: CHARACTER_ID,
      nodeId: NODE_ID,
    });

    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('redis down'),
      expect.objectContaining({ errorCode: 'GATHER_GATEWAY_HANDLER_FAILED' }),
    );
    expect(socket.emit).toHaveBeenCalledWith(
      GATHER_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'unavailable' }),
    );
  });
});
