import { WORLD_OBJECT_SOCKET_EVENTS } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncSocket } from '../world/world-sync.gateway';
import {
  CUT_RATE_LIMIT_MAX_ACTIONS,
  WorldObjectsGateway,
} from './world-objects.gateway';
import type { WorldObjectsService } from './world-objects.service';

const INTENT = { mapId: 'atlas', objectId: '68:60:100:200' };
const EVENT = {
  mapId: 'atlas',
  change: { objectId: INTENT.objectId, cutAtMs: 1, regrowAtMs: 2 },
  serverNowMs: 1,
};

function setup(authenticated = true) {
  const cut = jest.fn().mockResolvedValue({ kind: 'ok', event: EVENT });
  const roomEmit = jest.fn();
  const gateway = new WorldObjectsGateway(
    { cut } as unknown as WorldObjectsService,
    { emitEvent: jest.fn() } as unknown as StructuredLoggerService,
  );
  const emit = jest.fn();
  const socket = {
    id: 's1',
    data: authenticated ? { account: { accountId: 'conta' } } : {},
    emit,
  } as unknown as WorldSyncSocket;
  gateway.server = {
    to: jest.fn(() => ({ emit: roomEmit })),
  } as unknown as WorldObjectsGateway['server'];
  const errorCode = () =>
    (emit.mock.calls.at(-1) as [string, { code: string }] | undefined)?.[1]
      .code;
  return { cut, emit, errorCode, gateway, roomEmit, socket };
}

describe('WorldObjectsGateway', () => {
  it('avisa todo mundo do mapa quando a árvore cai', async () => {
    const { cut, gateway, roomEmit, socket } = setup();
    await gateway.handleCut(socket, INTENT);
    expect(cut).toHaveBeenCalledWith('s1', INTENT, expect.any(Number));
    expect(roomEmit).toHaveBeenCalledWith(
      WORLD_OBJECT_SOCKET_EVENTS.STATE,
      EVENT,
    );
  });

  it('conta só para quem tentou quando o corte é recusado', async () => {
    const { cut, errorCode, gateway, roomEmit, socket } = setup();
    cut.mockResolvedValue({
      kind: 'error',
      error: { code: 'too_far', message: 'x' },
    });
    await gateway.handleCut(socket, INTENT);
    expect(roomEmit).not.toHaveBeenCalled();
    expect(errorCode()).toBe('too_far');
  });

  it('recusa quem não entrou na conta e o pedido com campo a mais', async () => {
    const visitor = setup(false);
    await visitor.gateway.handleCut(visitor.socket, INTENT);
    expect(visitor.errorCode()).toBe('unauthenticated');
    const player = setup();
    await player.gateway.handleCut(player.socket, { ...INTENT, extra: 1 });
    expect(player.errorCode()).toBe('invalid_request');
    expect(player.cut).not.toHaveBeenCalled();
  });

  it('segura golpes demais e libera ao desconectar', async () => {
    const { cut, errorCode, gateway, socket } = setup();
    for (let i = 0; i <= CUT_RATE_LIMIT_MAX_ACTIONS; i += 1) {
      await gateway.handleCut(socket, INTENT);
    }
    expect(cut).toHaveBeenCalledTimes(CUT_RATE_LIMIT_MAX_ACTIONS);
    expect(errorCode()).toBe('rate_limited');
    gateway.handleDisconnect(socket);
    await gateway.handleCut(socket, INTENT);
    expect(cut).toHaveBeenCalledTimes(CUT_RATE_LIMIT_MAX_ACTIONS + 1);
  });

  it('responde indisponível quando o banco falha', async () => {
    const { cut, errorCode, gateway, socket } = setup();
    cut.mockRejectedValue(new Error('banco fora'));
    await gateway.handleCut(socket, INTENT);
    expect(errorCode()).toBe('unavailable');
  });
});
