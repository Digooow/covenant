import { CRAFT_SOCKET_EVENTS } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncSocket } from '../world/world-sync.gateway';
import { CRAFT_EVENTS_PER_WINDOW, CraftingGateway } from './crafting.gateway';
import type { CraftingService } from './crafting.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';

function createSocket(withAccount = true) {
  return {
    id: 'socket-1',
    data: withAccount ? { account: { accountId: ACCOUNT_ID } } : {},
    emit: jest.fn(),
  };
}

function createHarness() {
  const crafting = {
    start: jest.fn().mockResolvedValue({
      kind: 'ok',
      value: { recipeId: 'tabua', times: 1, startedAtMs: 0, endsAtMs: 4_000 },
    }),
    collect: jest.fn().mockResolvedValue({
      kind: 'error',
      error: { code: 'not_ready', message: 'A criação ainda não terminou.' },
    }),
    cancel: jest.fn().mockResolvedValue(true),
  };
  const logger = { emitEvent: jest.fn() };
  const gateway = new CraftingGateway(
    crafting as unknown as CraftingService,
    logger as unknown as StructuredLoggerService,
  );
  return { crafting, logger, gateway };
}

const asSocket = (socket: ReturnType<typeof createSocket>) =>
  socket as unknown as WorldSyncSocket;

describe('CraftingGateway', () => {
  it('começa a criação e responde craft:started', async () => {
    const { crafting, gateway } = createHarness();
    const socket = createSocket();
    await gateway.handleStart(asSocket(socket), {
      characterId: CHARACTER_ID,
      recipeId: 'tabua',
      times: 1,
    });
    expect(crafting.start).toHaveBeenCalledWith(
      { connectionId: 'socket-1', accountId: ACCOUNT_ID },
      { characterId: CHARACTER_ID, recipeId: 'tabua', times: 1 },
      expect.any(Number),
    );
    expect(socket.emit).toHaveBeenCalledWith(
      CRAFT_SOCKET_EVENTS.STARTED,
      expect.objectContaining({ recipeId: 'tabua' }),
    );
  });

  it('manda o erro em craft:error', async () => {
    const { gateway } = createHarness();
    const socket = createSocket();
    await gateway.handleCollect(asSocket(socket), {
      characterId: CHARACTER_ID,
    });
    expect(socket.emit).toHaveBeenCalledWith(
      CRAFT_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'not_ready' }),
    );
  });

  it('cancela e responde craft:cancelled', async () => {
    const { crafting, gateway } = createHarness();
    const socket = createSocket();
    await gateway.handleCancel(asSocket(socket), { characterId: CHARACTER_ID });
    expect(crafting.cancel).toHaveBeenCalledWith(
      { connectionId: 'socket-1', accountId: ACCOUNT_ID },
      { characterId: CHARACTER_ID },
    );
    expect(socket.emit).toHaveBeenCalledWith(CRAFT_SOCKET_EVENTS.CANCELLED, {
      cancelled: true,
    });
  });

  it('emite craft:error tipado em socket sem sessão e corpo inválido', async () => {
    const { crafting, gateway } = createHarness();
    const anon = createSocket(false);
    const badStart = createSocket();
    const badCancel = createSocket();
    await gateway.handleStart(asSocket(anon), {
      characterId: CHARACTER_ID,
      recipeId: 'tabua',
      times: 1,
    });
    await gateway.handleStart(asSocket(badStart), { recipeId: 'tabua' });
    await gateway.handleCancel(asSocket(badCancel), {});
    expect(crafting.start).not.toHaveBeenCalled();
    expect(crafting.cancel).not.toHaveBeenCalled();
    expect(anon.emit).toHaveBeenCalledWith(
      CRAFT_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'unauthenticated' }),
    );
    expect(badStart.emit).toHaveBeenCalledWith(
      CRAFT_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'invalid_request' }),
    );
    expect(badCancel.emit).toHaveBeenCalledWith(
      CRAFT_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'invalid_request' }),
    );
  });

  it('emite rate_limited acima do orçamento e libera quando o socket sai', async () => {
    const { crafting, gateway } = createHarness();
    const socket = createSocket();
    const body = { characterId: CHARACTER_ID };
    for (let index = 0; index <= CRAFT_EVENTS_PER_WINDOW; index += 1) {
      await gateway.handleCollect(asSocket(socket), body);
    }
    expect(crafting.collect).toHaveBeenCalledTimes(CRAFT_EVENTS_PER_WINDOW);
    expect(socket.emit).toHaveBeenLastCalledWith(
      CRAFT_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'rate_limited' }),
    );
    gateway.handleDisconnect(asSocket(socket));
    await gateway.handleCollect(asSocket(socket), body);
    expect(crafting.collect).toHaveBeenCalledTimes(CRAFT_EVENTS_PER_WINDOW + 1);
  });

  it('loga erro estruturado e emite unavailable quando o serviço lança exceção', async () => {
    const { crafting, logger, gateway } = createHarness();
    const socket = createSocket();
    crafting.collect.mockRejectedValueOnce(new Error('postgres timeout'));
    await gateway.handleCollect(asSocket(socket), {
      characterId: CHARACTER_ID,
    });
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('postgres timeout'),
      expect.objectContaining({
        errorCode: 'CRAFT_GATEWAY_HANDLER_FAILED',
      }),
    );
    expect(socket.emit).toHaveBeenCalledWith(
      CRAFT_SOCKET_EVENTS.ERROR,
      expect.objectContaining({ code: 'unavailable' }),
    );
  });
});
