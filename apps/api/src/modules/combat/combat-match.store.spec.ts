import { createCombatMatch } from '@covenant/shared';
import type { RedisService } from '../../infra/redis.service';
import { REPLACE_COMBAT_MATCH_IF_UNCHANGED_LUA_SCRIPT } from './combat-match.lua';
import {
  COMBAT_MATCH_TTL_SECONDS,
  CombatMatchStore,
  combatMatchKey,
} from './combat-match.store';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';

function createRedisMock() {
  return {
    getString: jest.fn(),
    setStringEx: jest.fn().mockResolvedValue(undefined),
    evalScript: jest.fn(),
  };
}

describe('CombatMatchStore', () => {
  let redis: ReturnType<typeof createRedisMock>;
  let store: CombatMatchStore;

  beforeEach(() => {
    redis = createRedisMock();
    store = new CombatMatchStore(redis as unknown as RedisService);
  });

  it('saves the match as JSON under the account key with a TTL', async () => {
    const state = createCombatMatch(MATCH_ID);
    await store.save(ACCOUNT_ID, state);
    expect(redis.setStringEx).toHaveBeenCalledWith(
      `combat:match:${ACCOUNT_ID}`,
      COMBAT_MATCH_TTL_SECONDS,
      JSON.stringify(state),
    );
  });

  it('loads a stored match with the exact stored JSON as its revision', async () => {
    const state = createCombatMatch(MATCH_ID);
    const raw = JSON.stringify(state);
    redis.getString.mockResolvedValue(raw);
    await expect(store.loadSnapshot(ACCOUNT_ID)).resolves.toEqual({
      state,
      revision: raw,
    });
    expect(redis.getString).toHaveBeenCalledWith(combatMatchKey(ACCOUNT_ID));
  });

  it('treats a missing, corrupt or tampered entry as no match', async () => {
    redis.getString.mockResolvedValueOnce(null);
    await expect(store.loadSnapshot(ACCOUNT_ID)).resolves.toBeNull();
    redis.getString.mockResolvedValueOnce('{not json');
    await expect(store.loadSnapshot(ACCOUNT_ID)).resolves.toBeNull();
    redis.getString.mockResolvedValueOnce(
      JSON.stringify({
        ...createCombatMatch(MATCH_ID),
        status: 'won-by-cheat',
      }),
    );
    await expect(store.loadSnapshot(ACCOUNT_ID)).resolves.toBeNull();
  });

  it('replaces the match through the compare-and-set script', async () => {
    const next = { ...createCombatMatch(MATCH_ID), turn: 2 };
    redis.evalScript.mockResolvedValueOnce(1);
    await expect(
      store.replaceIfUnchanged(ACCOUNT_ID, 'revision-lida', next),
    ).resolves.toBe(true);
    expect(redis.evalScript).toHaveBeenCalledWith(
      'combat_match_cas',
      REPLACE_COMBAT_MATCH_IF_UNCHANGED_LUA_SCRIPT,
      [combatMatchKey(ACCOUNT_ID)],
      ['revision-lida', JSON.stringify(next), String(COMBAT_MATCH_TTL_SECONDS)],
    );
  });

  it('reports false when the stored match changed since it was read', async () => {
    redis.evalScript.mockResolvedValueOnce(0);
    await expect(
      store.replaceIfUnchanged(
        ACCOUNT_ID,
        'revision-velha',
        createCombatMatch(MATCH_ID),
      ),
    ).resolves.toBe(false);
  });
});
