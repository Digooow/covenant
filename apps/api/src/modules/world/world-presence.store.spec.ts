import type { RedisService } from '../../infra/redis.service';
import { WorldPresenceStore, buildPresenceKeys } from './world-presence.store';

const STATE = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
  mapId: 'porto-alvor' as const,
  seq: 3,
  position: { x: 1, y: 0, z: -2 },
  yawRad: 0.5,
  locomotion: 'run' as const,
  serverTimeMs: 1_000,
};

function createStore(evalResult: unknown = 0) {
  const redis = { evalScript: jest.fn().mockResolvedValue(evalResult) };
  return {
    store: new WorldPresenceStore(redis as unknown as RedisService),
    redis,
  };
}

describe('WorldPresenceStore (Redis/Upstash)', () => {
  it('uses a cluster hash tag so hash and sorted set share a slot', () => {
    expect(buildPresenceKeys('porto-alvor')).toEqual([
      'world:presence:{porto-alvor}',
      'world:presence:{porto-alvor}:seen',
    ]);
  });

  it('upserts presence atomically with heartbeat TTL', async () => {
    const { store, redis } = createStore();
    await store.upsert(STATE, 5_000);
    expect(redis.evalScript).toHaveBeenCalledWith(
      'world_presence_upsert',
      expect.stringContaining('ZRANGEBYSCORE'),
      buildPresenceKeys('porto-alvor'),
      [STATE.accountId, JSON.stringify(STATE), '5000', '45000'],
    );
  });

  it('drops corrupted or invalid entries from the snapshot', async () => {
    const { store } = createStore([
      JSON.stringify(STATE),
      '{not-json',
      JSON.stringify({ ...STATE, accountId: 'nope' }),
      null,
    ]);
    expect(await store.snapshot('porto-alvor', 5_000)).toEqual([STATE]);
  });

  it('returns an empty snapshot for unexpected Redis replies and removes members', async () => {
    const { store, redis } = createStore('OK');
    expect(await store.snapshot('porto-alvor', 5_000)).toEqual([]);
    await store.remove('porto-alvor', STATE.accountId);
    expect(redis.evalScript).toHaveBeenLastCalledWith(
      'world_presence_remove',
      expect.any(String),
      buildPresenceKeys('porto-alvor'),
      [STATE.accountId],
    );
  });
});
