import { WORLD_SYNC_LIMITS } from '@covenant/shared';
import type { RedisService } from '../../infra/redis.service';
import {
  WorldLastPositionStore,
  buildLastPositionKey,
} from './world-last-position.store';

const ACCOUNT_ID = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const MAP_ID = 'porto-alvor';

function createStore(stored: string | null) {
  const redis = {
    getString: jest.fn().mockResolvedValue(stored),
    setStringEx: jest.fn().mockResolvedValue(undefined),
  };
  const store = new WorldLastPositionStore(redis as unknown as RedisService);
  return { store, redis };
}

describe('WorldLastPositionStore (posição persistente por conta)', () => {
  it('builds a hash-tagged key per map and account', () => {
    expect(buildLastPositionKey(MAP_ID, ACCOUNT_ID)).toBe(
      `world:last-position:{${MAP_ID}}:${ACCOUNT_ID}`,
    );
  });

  it('reads a valid stored position', async () => {
    const { store } = createStore(JSON.stringify({ x: 3, y: 0.5, z: -2 }));
    await expect(store.read(MAP_ID, ACCOUNT_ID)).resolves.toEqual({
      x: 3,
      y: 0.5,
      z: -2,
    });
  });

  it('ignores missing, corrupted or out-of-range payloads', async () => {
    await expect(
      createStore(null).store.read(MAP_ID, ACCOUNT_ID),
    ).resolves.toBeNull();
    await expect(
      createStore('{oops').store.read(MAP_ID, ACCOUNT_ID),
    ).resolves.toBeNull();
    await expect(
      createStore(JSON.stringify({ x: 999_999, y: 0, z: 0 })).store.read(
        MAP_ID,
        ACCOUNT_ID,
      ),
    ).resolves.toBeNull();
  });

  it('saves the position with the long-lived TTL', async () => {
    const { store, redis } = createStore(null);
    await store.save(MAP_ID, ACCOUNT_ID, { x: 1, y: 0, z: 2 });
    expect(redis.setStringEx).toHaveBeenCalledWith(
      buildLastPositionKey(MAP_ID, ACCOUNT_ID),
      WORLD_SYNC_LIMITS.LAST_POSITION_TTL_SEC,
      JSON.stringify({ x: 1, y: 0, z: 2 }),
    );
  });
});
