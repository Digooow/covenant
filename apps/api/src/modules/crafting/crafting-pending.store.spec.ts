import type { RedisService } from '../../infra/redis.service';
import {
  CRAFT_PENDING_GRACE_SECONDS,
  CraftPendingStore,
  craftPendingKey,
} from './crafting-pending.store';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const STATE = {
  characterId: '660e8400-e29b-41d4-a716-446655440000',
  recipeId: 'tabua',
  times: 2,
  startedAtMs: 1_000,
  endsAtMs: 9_500,
};

function createRedisMock() {
  return {
    setStringNxEx: jest.fn().mockResolvedValue(true),
    consumeString: jest.fn(),
    delKeys: jest.fn().mockResolvedValue(1),
  };
}

describe('CraftPendingStore', () => {
  let redis: ReturnType<typeof createRedisMock>;
  let store: CraftPendingStore;

  beforeEach(() => {
    redis = createRedisMock();
    store = new CraftPendingStore(redis as unknown as RedisService);
  });

  it('grava a fila só se não houver outra, com prazo até o fim mais a folga', async () => {
    await expect(store.start(ACCOUNT_ID, STATE, 1_000)).resolves.toBe(true);
    expect(redis.setStringNxEx).toHaveBeenCalledWith(
      craftPendingKey(ACCOUNT_ID),
      9 + CRAFT_PENDING_GRACE_SECONDS,
      JSON.stringify(STATE),
    );
  });

  it('tira a fila de uma vez e devolve o estado lido', async () => {
    redis.consumeString.mockResolvedValue(JSON.stringify(STATE));
    await expect(store.claim(ACCOUNT_ID)).resolves.toEqual(STATE);
    expect(redis.consumeString).toHaveBeenCalledWith(
      `craft:pending:${ACCOUNT_ID}`,
    );
  });

  it('ignora JSON quebrado ou fora do contrato', async () => {
    redis.consumeString.mockResolvedValueOnce('{quebrado');
    await expect(store.claim(ACCOUNT_ID)).resolves.toBeNull();
    redis.consumeString.mockResolvedValueOnce(
      JSON.stringify({ recipeId: 'x' }),
    );
    await expect(store.claim(ACCOUNT_ID)).resolves.toBeNull();
    redis.consumeString.mockResolvedValueOnce(null);
    await expect(store.claim(ACCOUNT_ID)).resolves.toBeNull();
  });

  it('devolve a fila com a folga quando o prazo já passou', async () => {
    await store.restore(ACCOUNT_ID, STATE, 20_000);
    expect(redis.setStringNxEx).toHaveBeenCalledWith(
      craftPendingKey(ACCOUNT_ID),
      CRAFT_PENDING_GRACE_SECONDS,
      JSON.stringify(STATE),
    );
  });

  it('cancela e diz se havia fila', async () => {
    await expect(store.cancel(ACCOUNT_ID)).resolves.toBe(true);
    redis.delKeys.mockResolvedValueOnce(0);
    await expect(store.cancel(ACCOUNT_ID)).resolves.toBe(false);
  });
});
