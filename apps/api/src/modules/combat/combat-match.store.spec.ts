import { createCombatMatch } from '@covenant/shared';
import type { RedisService } from '../../infra/redis.service';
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

  it('loads a stored match and validates it against the shared schema', async () => {
    const state = createCombatMatch(MATCH_ID);
    redis.getString.mockResolvedValue(JSON.stringify(state));
    await expect(store.load(ACCOUNT_ID)).resolves.toEqual(state);
    expect(redis.getString).toHaveBeenCalledWith(combatMatchKey(ACCOUNT_ID));
  });

  it('treats a missing, corrupt or tampered entry as no match', async () => {
    redis.getString.mockResolvedValueOnce(null);
    await expect(store.load(ACCOUNT_ID)).resolves.toBeNull();
    redis.getString.mockResolvedValueOnce('{not json');
    await expect(store.load(ACCOUNT_ID)).resolves.toBeNull();
    redis.getString.mockResolvedValueOnce(
      JSON.stringify({
        ...createCombatMatch(MATCH_ID),
        status: 'won-by-cheat',
      }),
    );
    await expect(store.load(ACCOUNT_ID)).resolves.toBeNull();
  });
});
