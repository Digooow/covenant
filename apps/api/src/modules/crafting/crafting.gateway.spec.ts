import { CRAFT_SOCKET_EVENTS } from '@covenant/shared';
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
  const gateway = new CraftingGateway(crafting as unknown as CraftingService);
  return { crafting, gateway };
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
    const { gateway } = createHarness();
    const socket = createSocket();
    await gateway.handleCancel(asSocket(socket), { characterId: CHARACTER_ID });
    expect(socket.emit).toHaveBeenCalledWith(CRAFT_SOCKET_EVENTS.CANCELLED, {
      cancelled: true,
    });
  });

  it('ignora socket sem sessão e corpo inválido', async () => {
    const { crafting, gateway } = createHarness();
    await gateway.handleStart(asSocket(createSocket(false)), {
      characterId: CHARACTER_ID,
      recipeId: 'tabua',
      times: 1,
    });
    await gateway.handleStart(asSocket(createSocket()), { recipeId: 'tabua' });
    await gateway.handleCancel(asSocket(createSocket()), {});
    expect(crafting.start).not.toHaveBeenCalled();
    expect(crafting.cancel).not.toHaveBeenCalled();
  });

  it('ignora pedidos acima do orçamento até o socket sair', async () => {
    const { crafting, gateway } = createHarness();
    const socket = createSocket();
    const body = { characterId: CHARACTER_ID };
    for (let index = 0; index <= CRAFT_EVENTS_PER_WINDOW; index += 1) {
      await gateway.handleCollect(asSocket(socket), body);
    }
    expect(crafting.collect).toHaveBeenCalledTimes(CRAFT_EVENTS_PER_WINDOW);
    gateway.handleDisconnect(asSocket(socket));
    await gateway.handleCollect(asSocket(socket), body);
    expect(crafting.collect).toHaveBeenCalledTimes(CRAFT_EVENTS_PER_WINDOW + 1);
  });
});
