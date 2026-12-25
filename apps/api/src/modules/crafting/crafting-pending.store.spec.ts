import type { RedisService } from '../../infra/redis.service';
import {
  CRAFT_PENDING_GRACE_SECONDS,
  CraftPendingStore,
  craftPendingKey,
} from './crafting-pending.store';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const STATE = {
  characterId: CHARACTER_ID,
  recipeId: 'tabua',
  times: 2,
  startedAtMs: 1_000,
  endsAtMs: 9_500,
};
const STORED = JSON.stringify({ accountId: ACCOUNT_ID, state: STATE });

function createRedisMock() {
  return {
    setStringNxEx: jest.fn().mockResolvedValue(true),
    evalScript: jest.fn(),
  };
}

describe('CraftPendingStore', () => {
  let redis: ReturnType<typeof createRedisMock>;
  let store: CraftPendingStore;

  beforeEach(() => {
    redis = createRedisMock();
    store = new CraftPendingStore(redis as unknown as RedisService);
  });

  it('grava a fila por personagem com accountId no envelope e prazo mais folga', async () => {
    await expect(store.start(ACCOUNT_ID, STATE, 1_000)).resolves.toBe(true);
    expect(redis.setStringNxEx).toHaveBeenCalledWith(
      craftPendingKey(CHARACTER_ID),
      9 + CRAFT_PENDING_GRACE_SECONDS,
      STORED,
    );
  });

  it('valida dono, personagem e horário via Lua antes de consumir', async () => {
    redis.evalScript.mockResolvedValueOnce(['claimed', STORED]);
    await expect(
      store.claimReady(ACCOUNT_ID, CHARACTER_ID, 10_000),
    ).resolves.toEqual({ status: 'claimed', state: STATE });
    expect(redis.evalScript).toHaveBeenCalledWith(
      'craft_claim_ready',
      expect.any(String),
      [`craft:pending:${CHARACTER_ID}`],
      [ACCOUNT_ID, CHARACTER_ID, '10000'],
    );
  });

  it('propaga not_ready e missing sem apagar a fila antecipada', async () => {
    redis.evalScript.mockResolvedValueOnce(['not_ready']);
    await expect(
      store.claimReady(ACCOUNT_ID, CHARACTER_ID, 5_000),
    ).resolves.toEqual({ status: 'not_ready' });
    redis.evalScript.mockResolvedValueOnce(['missing']);
    await expect(
      store.claimReady(ACCOUNT_ID, CHARACTER_ID, 10_000),
    ).resolves.toEqual({ status: 'missing' });
  });

  it('ignora JSON quebrado, contrato inválido ou dono divergente', async () => {
    redis.evalScript.mockResolvedValueOnce(['claimed', '{quebrado']);
    await expect(
      store.claimReady(ACCOUNT_ID, CHARACTER_ID, 10_000),
    ).resolves.toEqual({ status: 'missing' });
    redis.evalScript.mockResolvedValueOnce([
      'claimed',
      JSON.stringify({ accountId: CHARACTER_ID, state: STATE }),
    ]);
    await expect(
      store.claimReady(ACCOUNT_ID, CHARACTER_ID, 10_000),
    ).resolves.toEqual({ status: 'missing' });
    redis.evalScript.mockResolvedValueOnce([
      'claimed',
      JSON.stringify({ accountId: ACCOUNT_ID, state: { recipeId: 'x' } }),
    ]);
    await expect(
      store.claimReady(ACCOUNT_ID, CHARACTER_ID, 10_000),
    ).resolves.toEqual({ status: 'missing' });
  });

  it('devolve a fila com a folga quando o prazo já passou', async () => {
    await store.restore(ACCOUNT_ID, STATE, 20_000);
    expect(redis.setStringNxEx).toHaveBeenCalledWith(
      craftPendingKey(CHARACTER_ID),
      CRAFT_PENDING_GRACE_SECONDS,
      STORED,
    );
  });

  it('cancela somente quando o Lua confirma a mesma conta', async () => {
    redis.evalScript.mockResolvedValueOnce(1);
    await expect(store.cancel(ACCOUNT_ID, CHARACTER_ID)).resolves.toBe(true);
    redis.evalScript.mockResolvedValueOnce(0);
    await expect(store.cancel(ACCOUNT_ID, CHARACTER_ID)).resolves.toBe(false);
    expect(redis.evalScript).toHaveBeenCalledWith(
      'craft_cancel',
      expect.any(String),
      [`craft:pending:${CHARACTER_ID}`],
      [ACCOUNT_ID],
    );
  });
});
