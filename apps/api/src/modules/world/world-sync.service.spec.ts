import type { ConfigService } from '@nestjs/config';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_SYNC_LIMITS,
  type WorldMoveIntent,
  computeAllowedTravel,
  getWorldMapLayout,
  resolveTeleportLanding,
  spawnPointFor,
  worldSpawnPosition,
} from '@covenant/shared';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { CharacterRepository } from '../characters/character.repository';
import type { WorldLastPositionStore } from './world-last-position.store';
import type { WorldPresenceStore } from './world-presence.store';
import { WorldSyncService } from './world-sync.service';

const ACCOUNT = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
  role: 'PLAYER' as const,
};
const ADMIN_ACCOUNT = { ...ACCOUNT, role: 'ADMIN' as const };
const OTHER_ACCOUNT_ID = '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
const MAP_ID = DEFAULT_WORLD_MAP_ID;

function buildIntent(seq: number, x: number): WorldMoveIntent {
  return {
    mapId: MAP_ID,
    seq,
    position: { x, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'walk',
  };
}

function createService(multiReplicaEnabled = false) {
  const activeConns = new Map<string, Set<string>>();
  const presence = {
    upsert: jest.fn().mockResolvedValue(undefined),
    snapshot: jest.fn().mockResolvedValue([
      {
        accountId: OTHER_ACCOUNT_ID,
        username: 'outro',
        mapId: MAP_ID,
        seq: 1,
        position: { x: 1, y: 0, z: 1 },
        yawRad: 0,
        locomotion: 'idle',
        serverTimeMs: 0,
      },
      {
        accountId: ACCOUNT.accountId,
        username: ACCOUNT.username,
        mapId: MAP_ID,
        seq: 1,
        position: { x: 0, y: 0, z: 0 },
        yawRad: 0,
        locomotion: 'idle',
        serverTimeMs: 0,
      },
    ]),
    remove: jest.fn().mockResolvedValue(undefined),
    registerConnection: jest.fn(
      (mapId: string, accountId: string, connId: string) => {
        const key = `${mapId}:${accountId}`;
        const set = activeConns.get(key) ?? new Set<string>();
        set.add(connId);
        activeConns.set(key, set);
        return Promise.resolve();
      },
    ),
    unregisterConnectionAndRemoveIfLast: jest.fn(
      (mapId: string, accountId: string, connId: string) => {
        const key = `${mapId}:${accountId}`;
        const set = activeConns.get(key);
        set?.delete(connId);
        if (set && set.size > 0) {
          return Promise.resolve(false);
        }
        activeConns.delete(key);
        return Promise.resolve(true);
      },
    ),
  };
  const logger = { emitEvent: jest.fn() };
  const lastPositions = {
    read: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const characters = {
    findAppearanceForAccount: jest.fn().mockResolvedValue(null),
  };
  const config = {
    get: jest.fn(() => multiReplicaEnabled),
  } as unknown as ConfigService<ApiEnvConfig, true>;
  const service = new WorldSyncService(
    presence as unknown as WorldPresenceStore,
    lastPositions as unknown as WorldLastPositionStore,
    characters as unknown as CharacterRepository,
    logger as unknown as StructuredLoggerService,
    config,
  );
  return { service, presence, logger, lastPositions, characters, config };
}

describe('WorldSyncService (sincronização autoritativa)', () => {
  it('joins a map, writes presence to Redis and returns a snapshot without the caller', async () => {
    const { service, presence } = createService();
    const { snapshot, left } = await service.join(
      'socket-1',
      ACCOUNT,
      MAP_ID,
      1_000,
    );

    expect(left).toBeNull();
    expect(snapshot.avatars.map((a) => a.accountId)).toEqual([
      OTHER_ACCOUNT_ID,
    ]);
    expect(presence.upsert).toHaveBeenCalledTimes(1);
  });

  it('exposes the authoritative position of a joined connection for reach checks', async () => {
    const { service } = createService();
    expect(service.positionOf('socket-1')).toBeNull();
    const { spawn } = await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    expect(service.positionOf('socket-1')).toMatchObject({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
      position: spawn.position,
    });
  });

  it('ignores moves before join, for another map, and replayed sequences', async () => {
    const { service } = createService();
    expect(await service.move('socket-1', buildIntent(1, 0), 0)).toEqual({
      kind: 'ignored',
    });

    await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    expect(
      await service.move(
        'socket-1',
        { ...buildIntent(1, 0), mapId: 'covenant-haven' },
        10,
      ),
    ).toEqual({ kind: 'ignored' });

    expect((await service.move('socket-1', buildIntent(5, 0), 100)).kind).toBe(
      'broadcast',
    );
    expect(await service.move('socket-1', buildIntent(5, 0), 200)).toEqual({
      kind: 'ignored',
    });
  });

  it('corrects speed hacks and coalesces Redis presence writes', async () => {
    const { service, presence } = createService();
    await service.join('socket-1', ACCOUNT, MAP_ID, 0);

    await service.move('socket-1', buildIntent(1, 0), 1_000);
    const hacked = await service.move('socket-1', buildIntent(2, 80), 1_100);

    expect(hacked.kind).toBe('broadcast');
    if (hacked.kind !== 'broadcast') return;
    expect(hacked.correction).not.toBeNull();
    expect(hacked.state.position.x).toBeLessThanOrEqual(
      1 + computeAllowedTravel(100).horizontal,
    );
    expect(hacked.state.position.x).toBeLessThan(80);
    expect(presence.upsert).toHaveBeenCalledTimes(2);

    await service.move(
      'socket-1',
      buildIntent(3, 0.5),
      1_000 + WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS,
    );
    expect(presence.upsert).toHaveBeenCalledTimes(3);
  });

  it('rate-limits floods of move intents per connection', async () => {
    const { service } = createService();
    await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    const outcomes = [];
    for (
      let seq = 1;
      seq <= WORLD_SYNC_LIMITS.MAX_MOVES_PER_SECOND + 3;
      seq += 1
    ) {
      outcomes.push(await service.move('socket-1', buildIntent(seq, 0), seq));
    }
    const ignored = outcomes.filter((o) => o.kind === 'ignored');
    expect(ignored).toHaveLength(3);
  });

  it('removes presence on leave and keeps working when Redis fails', async () => {
    const { service, presence, logger } = createService();
    presence.snapshot.mockRejectedValueOnce(new Error('redis down'));
    presence.remove.mockRejectedValueOnce(new Error('redis down'));

    const { snapshot } = await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    expect(snapshot.avatars).toEqual([]);

    expect(await service.leave('socket-1')).toEqual({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
    });
    expect(await service.leave('socket-1')).toBeNull();
    expect(presence.remove).toHaveBeenCalledWith(MAP_ID, ACCOUNT.accountId);
    expect(logger.emitEvent).toHaveBeenCalledTimes(2);
  });

  it('spawns at the default point and restores the last saved position on rejoin', async () => {
    const { service, lastPositions } = createService();
    const first = await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    expect(first.spawn).toEqual({
      mapId: MAP_ID,
      position: spawnPointFor(getWorldMapLayout(MAP_ID), ACCOUNT.accountId),
      restored: false,
    });

    const plazaHeight = worldSpawnPosition(getWorldMapLayout(MAP_ID)).y;
    lastPositions.read.mockResolvedValueOnce({ x: 6, y: plazaHeight, z: -5 });
    const second = await service.join('socket-2', ACCOUNT, MAP_ID, 10);
    expect(second.spawn.restored).toBe(true);
    expect(second.spawn.position.x).toBeCloseTo(6, 6);
    expect(second.spawn.position.y).toBe(plazaHeight);
    expect(second.spawn.position.z).toBeCloseTo(-5, 6);
  });

  it('seeds the anchor at spawn so the first move cannot teleport', async () => {
    const { service } = createService();
    await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    const outcome = await service.move('socket-1', buildIntent(1, 40), 100);
    expect(outcome.kind).toBe('broadcast');
    if (outcome.kind !== 'broadcast') return;
    expect(outcome.correction).not.toBeNull();
    expect(outcome.state.position.x).toBeLessThan(3);
  });

  it('saves the last position periodically and on leave, tolerating Redis failures', async () => {
    const { service, lastPositions, logger } = createService();
    lastPositions.read.mockResolvedValueOnce({ x: 0, y: 0, z: 0 });
    await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    await service.move('socket-1', buildIntent(1, 0.2), 100);
    expect(lastPositions.save).not.toHaveBeenCalled();

    await service.move(
      'socket-1',
      buildIntent(2, 0.4),
      WORLD_SYNC_LIMITS.LAST_POSITION_PERSIST_INTERVAL_MS,
    );
    expect(lastPositions.save).toHaveBeenCalledTimes(1);

    lastPositions.save.mockRejectedValueOnce(new Error('redis down'));
    await service.leave('socket-1');
    const saved = lastPositions.save.mock.lastCall as
      readonly [string, string, { readonly x: number }] | undefined;
    expect(saved?.[0]).toBe(MAP_ID);
    expect(saved?.[1]).toBe(ACCOUNT.accountId);
    expect(saved?.[2].x).toBeCloseTo(0.4, 6);
    expect(logger.emitEvent).toHaveBeenCalledTimes(1);
  });

  it('falls back to spawn when the last position cannot be read', async () => {
    const { service, lastPositions } = createService();
    lastPositions.read.mockRejectedValueOnce(new Error('redis down'));
    const { spawn } = await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    expect(spawn.restored).toBe(false);
  });

  it('teleports admins to the ground of the target, saves it and outranks in-flight moves', async () => {
    const { service, presence, lastPositions } = createService();
    await service.join('socket-1', ADMIN_ACCOUNT, MAP_ID, 0);
    await service.move('socket-1', buildIntent(4, 0.2), 100);
    const target = { x: 1_500, z: -900 };

    const outcome = await service.teleport(
      'socket-1',
      { mapId: MAP_ID, seq: 5, target },
      200,
    );

    const landing = resolveTeleportLanding(getWorldMapLayout(MAP_ID), target);
    if (outcome.kind !== 'teleported') throw new Error('teleport ignored');
    expect(outcome.arrival).toEqual({
      mapId: MAP_ID,
      seq: 6,
      position: landing,
    });
    expect(outcome.state.seq).toBe(6);
    expect(outcome.state.position).toEqual(landing);
    expect(outcome.state.locomotion).toBe('idle');
    expect(presence.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: landing }),
      200,
    );
    expect(lastPositions.save).toHaveBeenLastCalledWith(
      MAP_ID,
      ACCOUNT.accountId,
      landing,
    );
    await expect(
      service.move('socket-1', buildIntent(5, 0.4), 250),
    ).resolves.toEqual({
      kind: 'ignored',
    });
    const next = await service.move(
      'socket-1',
      {
        ...buildIntent(7, landing.x + 0.3),
        position: { ...landing, x: landing.x + 0.3 },
      },
      300,
    );
    expect(next).toEqual(
      expect.objectContaining({ kind: 'broadcast', correction: null }),
    );
  });

  it('refuses teleports from players, other maps and unknown connections', async () => {
    const { service } = createService();
    const request = { mapId: MAP_ID, seq: 1, target: { x: 10, z: 10 } };
    await expect(service.teleport('socket-1', request, 0)).resolves.toEqual({
      kind: 'ignored',
    });
    await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    await expect(service.teleport('socket-1', request, 10)).resolves.toEqual({
      kind: 'ignored',
    });
    await service.join('socket-2', ADMIN_ACCOUNT, MAP_ID, 0);
    await expect(
      service.teleport('socket-2', { ...request, mapId: 'covenant-haven' }, 10),
    ).resolves.toEqual({ kind: 'ignored' });
  });

  it('keeps presence active while another tab for the same account remains connected on the map', async () => {
    const { service, presence } = createService();
    await service.join('tab-1', ACCOUNT, MAP_ID, 0);
    await service.join('tab-2', ACCOUNT, MAP_ID, 10);

    expect(await service.leave('tab-1')).toBeNull();
    expect(presence.remove).not.toHaveBeenCalled();

    expect(await service.leave('tab-2')).toEqual({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
    });
    expect(presence.remove).toHaveBeenCalledWith(MAP_ID, ACCOUNT.accountId);
  });

  it('keeps presence across replicas when WS_REDIS_ADAPTER is enabled until the last replica disconnects', async () => {
    const shared = createService(true);
    const replicaA = shared.service;
    const replicaB = new WorldSyncService(
      shared.presence as unknown as WorldPresenceStore,
      shared.lastPositions as unknown as WorldLastPositionStore,
      shared.characters as unknown as CharacterRepository,
      shared.logger as unknown as StructuredLoggerService,
      shared.config,
    );

    await replicaA.join('repA-tab1', ACCOUNT, MAP_ID, 1_000);
    await replicaB.join('repB-tab1', ACCOUNT, MAP_ID, 1_100);
    expect(shared.presence.registerConnection).toHaveBeenCalledTimes(2);

    await expect(replicaA.leave('repA-tab1', 2_000)).resolves.toBeNull();
    expect(shared.presence.remove).not.toHaveBeenCalled();

    await expect(replicaB.leave('repB-tab1', 2_500)).resolves.toEqual({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
    });
    expect(
      shared.presence.unregisterConnectionAndRemoveIfLast,
    ).toHaveBeenCalledTimes(2);

    shared.presence.unregisterConnectionAndRemoveIfLast.mockRejectedValueOnce(
      new Error('redis down'),
    );
    await replicaA.join('repA-tab2', ACCOUNT, MAP_ID, 3_000);
    await expect(replicaA.leave('repA-tab2', 3_500)).resolves.toEqual({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
    });
    expect(shared.logger.emitEvent).toHaveBeenCalled();
  });

  it('corrects underground moves back up to the sampled terrain ground height', async () => {
    const { service } = createService();
    const { spawn } = await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    const undergroundIntent: WorldMoveIntent = {
      mapId: MAP_ID,
      seq: 1,
      position: {
        x: spawn.position.x,
        y: spawn.position.y - 2,
        z: spawn.position.z,
      },
      velocity: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      locomotion: 'walk',
    };

    const outcome = await service.move('socket-1', undergroundIntent, 1_000);
    expect(outcome.kind).toBe('broadcast');
    if (outcome.kind !== 'broadcast') return;
    expect(outcome.correction).not.toBeNull();
    expect(outcome.state.position.y).toBeCloseTo(spawn.position.y, 5);
  });
});
