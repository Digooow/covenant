import { COMBAT_REALTIME, COMBAT_SOCKET_EVENTS } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncSocket } from '../world/world-sync.gateway';
import type { WorldSyncService } from '../world/world-sync.service';
import { WorldCombatGateway } from './world-combat.gateway';
import type { WorldCombatSimulationService } from './world-combat-simulation.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

interface FakeSocket {
  readonly id: string;
  readonly data: {
    account?: { readonly accountId: string };
    readonly mapId?: 'atlas';
  };
  readonly emit: jest.Mock;
}

function createSocket(withAccount = true): FakeSocket {
  return {
    id: 'sock-combat-1',
    data: withAccount
      ? { account: { accountId: ACCOUNT_ID }, mapId: 'atlas' }
      : {},
    emit: jest.fn(),
  };
}

function createHarness() {
  const simulation = {
    setEmitter: jest.fn(),
    handleAttack: jest.fn().mockReturnValue({ ok: true }),
    handleGuard: jest.fn().mockReturnValue({ ok: true }),
    handleDodge: jest.fn().mockReturnValue({ ok: true }),
    updatePlayerPosition: jest.fn(),
    markPlayerDisconnected: jest.fn(),
  } satisfies Pick<
    WorldCombatSimulationService,
    | 'setEmitter'
    | 'handleAttack'
    | 'handleGuard'
    | 'handleDodge'
    | 'updatePlayerPosition'
    | 'markPlayerDisconnected'
  >;
  const worldSync = {
    positionOf: jest.fn().mockReturnValue(null),
  } satisfies Pick<WorldSyncService, 'positionOf'>;
  const logger = { emitEvent: jest.fn() } satisfies Pick<
    StructuredLoggerService,
    'emitEvent'
  >;
  const gateway = new WorldCombatGateway(
    simulation as unknown as WorldCombatSimulationService,
    worldSync as unknown as WorldSyncService,
    logger as unknown as StructuredLoggerService,
  );
  return { simulation, worldSync, logger, gateway };
}

const asSocket = (socket: FakeSocket): WorldSyncSocket =>
  socket as unknown as WorldSyncSocket;

describe('WorldCombatGateway', () => {
  it('encaminha intenções válidas de ataque, guarda e esquiva ao serviço', async () => {
    const { simulation, gateway } = createHarness();
    const socket = createSocket();

    await gateway.handleAttack(asSocket(socket), {
      targetId: 'mob:0:0:0:0',
    });
    await gateway.handleGuard(asSocket(socket), { active: true });
    await gateway.handleDodge(asSocket(socket), { dirX: 1, dirZ: 0 });

    expect(simulation.handleAttack).toHaveBeenCalledTimes(1);
    expect(simulation.handleGuard).toHaveBeenCalledTimes(1);
    expect(simulation.handleDodge).toHaveBeenCalledTimes(1);
  });

  it('rejeita socket sem sessão e payload inválido (.strict())', async () => {
    const { simulation, gateway } = createHarness();
    const anon = createSocket(false);
    const bad = createSocket(true);

    await gateway.handleAttack(asSocket(anon), {
      targetId: 'mob:0:0:0:0',
    });
    await gateway.handleAttack(asSocket(bad), {
      targetId: 'mob:0:0:0:0',
      extra: 1,
    });

    expect(simulation.handleAttack).not.toHaveBeenCalled();
    expect(anon.emit).toHaveBeenCalledWith(
      COMBAT_SOCKET_EVENTS.SYNC_ERROR,
      expect.objectContaining({ code: 'unauthenticated' }),
    );
    expect(bad.emit).toHaveBeenCalledWith(
      COMBAT_SOCKET_EVENTS.SYNC_ERROR,
      expect.objectContaining({ code: 'invalid_request' }),
    );
  });

  it('aplica limite de 10 intenções/s por socket e libera ao desconectar', async () => {
    const { simulation, gateway } = createHarness();
    const socket = createSocket(true);

    for (let i = 0; i < COMBAT_REALTIME.MAX_INTENTS_PER_SEC + 1; i += 1) {
      await gateway.handleGuard(asSocket(socket), { active: true });
    }
    expect(simulation.handleGuard).toHaveBeenCalledTimes(
      COMBAT_REALTIME.MAX_INTENTS_PER_SEC,
    );
    expect(socket.emit).toHaveBeenLastCalledWith(
      COMBAT_SOCKET_EVENTS.SYNC_ERROR,
      expect.objectContaining({ code: 'rate_limited' }),
    );

    gateway.handleDisconnect(asSocket(socket));
    expect(simulation.markPlayerDisconnected).toHaveBeenCalledWith(
      ACCOUNT_ID,
      expect.any(Number),
    );
    await gateway.handleGuard(asSocket(socket), { active: false });
    expect(simulation.handleGuard).toHaveBeenCalledTimes(
      COMBAT_REALTIME.MAX_INTENTS_PER_SEC + 1,
    );
  });

  it('emite combat:sync-error quando a simulação recusa a ação', async () => {
    const { simulation, gateway } = createHarness();
    const socket = createSocket(true);
    simulation.handleAttack.mockReturnValueOnce({
      ok: false,
      error: { code: 'unknown_target', message: 'Alvo desconhecido.' },
    });

    await gateway.handleAttack(asSocket(socket), {
      targetId: 'mob:9:9:0:0',
    });
    expect(socket.emit).toHaveBeenCalledWith(COMBAT_SOCKET_EVENTS.SYNC_ERROR, {
      code: 'unknown_target',
      message: 'Alvo desconhecido.',
    });
  });

  it('loga erro estruturado e responde unavailable quando o serviço lança exceção', async () => {
    const { simulation, logger, gateway } = createHarness();
    const socket = createSocket(true);
    simulation.handleAttack.mockImplementationOnce(() => {
      throw new Error('sim crash');
    });

    await gateway.handleAttack(asSocket(socket), {
      targetId: 'mob:0:0:0:0',
    });
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('sim crash'),
      expect.objectContaining({
        errorCode: 'WORLD_COMBAT_GATEWAY_HANDLER_FAILED',
      }),
    );
    expect(socket.emit).toHaveBeenCalledWith(
      COMBAT_SOCKET_EVENTS.SYNC_ERROR,
      expect.objectContaining({ code: 'unavailable' }),
    );
  });
});
