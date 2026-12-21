import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { type ApiEnvConfig, validateApiEnv } from '../src/config/env.schema';
import { RedisService } from '../src/infra/redis.service';
import {
  WorldPresenceStore,
  buildPresenceConnectionKey,
  buildPresenceKeys,
} from '../src/modules/world/world-presence.store';
import {
  type IntegrationBackingServicesHandle,
  startIntegrationBackingServices,
} from './integration-containers.helper';

jest.setTimeout(120_000);

describe('MEL-51 Real Redis Multi-Replica World Presence', () => {
  let backingHandle: IntegrationBackingServicesHandle | null = null;
  let redis: RedisService;
  const createdKeys: string[] = [];

  beforeAll(async () => {
    backingHandle = await startIntegrationBackingServices();
    const config = new ConfigService<ApiEnvConfig, true>(
      validateApiEnv(process.env),
    );
    redis = new RedisService(config);
  });

  afterAll(async () => {
    if (createdKeys.length > 0) {
      await redis.delKeys(...createdKeys).catch(() => undefined);
    }
    await redis.onModuleDestroy();
    if (backingHandle) {
      await backingHandle.stop();
    }
  });

  it('keeps presence alive until the last replica disconnects and removes it atomically in Lua', async () => {
    const store = new WorldPresenceStore(redis);
    const mapId = 'porto-alvor' as const;
    const accountId = randomUUID();
    const nowMs = Date.now();
    createdKeys.push(
      ...buildPresenceKeys(mapId),
      buildPresenceConnectionKey(mapId, accountId),
    );

    await store.upsert(
      {
        accountId,
        username: `Rep_${accountId.slice(0, 6)}`,
        mapId,
        seq: 1,
        position: { x: 0, y: 0, z: 0 },
        yawRad: 0,
        locomotion: 'idle',
        serverTimeMs: nowMs,
      },
      nowMs,
    );
    await Promise.all([
      store.registerConnection(mapId, accountId, 'rep-a-1', nowMs),
      store.registerConnection(mapId, accountId, 'rep-b-1', nowMs),
    ]);

    const isPresent = async (ts: number) =>
      (await store.snapshot(mapId, ts)).some(
        (entry) => entry.accountId === accountId,
      );

    await expect(
      store.unregisterConnectionAndRemoveIfLast(
        mapId,
        accountId,
        'rep-a-1',
        nowMs + 100,
      ),
    ).resolves.toBe(false);
    await expect(isPresent(nowMs + 100)).resolves.toBe(true);

    await expect(
      store.unregisterConnectionAndRemoveIfLast(
        mapId,
        accountId,
        'rep-b-1',
        nowMs + 200,
      ),
    ).resolves.toBe(true);
    await expect(isPresent(nowMs + 200)).resolves.toBe(false);
  });
});
