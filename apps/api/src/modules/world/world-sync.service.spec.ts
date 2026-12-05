import { WORLD_SYNC_LIMITS, type WorldMoveIntent } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldPresenceEventsPublisher } from './world-presence-events.publisher';
import type { WorldPresenceStore } from './world-presence.store';
import { WorldSyncService } from './world-sync.service';

const ACCOUNT = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
};
const OTHER_ACCOUNT_ID = '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
const MAP_ID = 'porto-alvor';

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

function createService() {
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
  };
  const publisher = { publish: jest.fn().mockResolvedValue(undefined) };
  const logger = { emitEvent: jest.fn() };
  const service = new WorldSyncService(
    presence as unknown as WorldPresenceStore,
    publisher as unknown as WorldPresenceEventsPublisher,
    logger as unknown as StructuredLoggerService,
  );
  return { service, presence, publisher, logger };
}

describe('WorldSyncService (sincronização autoritativa)', () => {
  it('joins a map, publishes presence to Redpanda and returns a snapshot without the caller', async () => {
    const { service, publisher } = createService();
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
    expect(publisher.publish).toHaveBeenCalledWith(
      'world.presence.joined',
      ACCOUNT,
      MAP_ID,
    );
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
        { ...buildIntent(1, 0), mapId: 'outro-mapa' },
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
    expect(hacked.state.position.x).toBeLessThan(1);
    expect(presence.upsert).toHaveBeenCalledTimes(1);

    await service.move(
      'socket-1',
      buildIntent(3, 0.5),
      1_000 + WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS,
    );
    expect(presence.upsert).toHaveBeenCalledTimes(2);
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
    const { service, presence, publisher, logger } = createService();
    presence.snapshot.mockRejectedValueOnce(new Error('redis down'));
    presence.remove.mockRejectedValueOnce(new Error('redis down'));

    const { snapshot } = await service.join('socket-1', ACCOUNT, MAP_ID, 0);
    expect(snapshot.avatars).toEqual([]);

    expect(await service.leave('socket-1')).toEqual({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
    });
    expect(await service.leave('socket-1')).toBeNull();
    expect(publisher.publish).toHaveBeenCalledWith(
      'world.presence.left',
      ACCOUNT,
      MAP_ID,
    );
    expect(logger.emitEvent).toHaveBeenCalledTimes(2);
  });
});
