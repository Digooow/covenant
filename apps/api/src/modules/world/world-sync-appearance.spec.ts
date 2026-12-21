import type { ConfigService } from '@nestjs/config';
import {
  type CharacterAppearance,
  DEFAULT_WORLD_MAP_ID,
  type WorldMoveIntent,
} from '@covenant/shared';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { CharacterRepository } from '../characters/character.repository';
import { APPEARANCE_SYNC_COOLDOWN_MS } from './world-sync-connection.util';
import type { WorldLastPositionStore } from './world-last-position.store';
import type { WorldPresenceStore } from './world-presence.store';
import { WorldSyncService } from './world-sync.service';

const ACCOUNT = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
  role: 'ADMIN' as const,
};
const MAP_ID = DEFAULT_WORLD_MAP_ID;
const SELECTED_CHAR_ID = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
const OTHER_CHAR_ID = '3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f';
const SAVED_APPEARANCE: CharacterAppearance = {
  bodyModel: 'female',
  skinTone: 'sand',
  hairStyle: 'long',
  hairColor: 'copper',
  outfitStyle: 'cloak',
  outfitColor: 'slate',
};
const ALT_APPEARANCE: CharacterAppearance = {
  ...SAVED_APPEARANCE,
  bodyModel: 'male',
  hairStyle: 'braid',
  outfitStyle: 'vest',
};

function createDeferredAppearance() {
  let resolveFn: ((value: CharacterAppearance) => void) | undefined;
  const promise = new Promise<CharacterAppearance>((resolve) => {
    resolveFn = resolve;
  });
  return {
    promise,
    resolve: (value: CharacterAppearance) => resolveFn?.(value),
  };
}

function createFixture() {
  const presence = {
    upsert: jest.fn().mockResolvedValue(undefined),
    snapshot: jest.fn().mockResolvedValue([]),
    remove: jest.fn().mockResolvedValue(undefined),
    registerConnection: jest.fn().mockResolvedValue(undefined),
    unregisterConnectionAndRemoveIfLast: jest.fn().mockResolvedValue(true),
  };
  const lastPositions = {
    read: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const characters = {
    findAppearanceForAccount: jest.fn().mockResolvedValue(null),
  };
  const logger = { emitEvent: jest.fn() };
  const config = {
    get: jest.fn(() => false),
  } as unknown as ConfigService<ApiEnvConfig, true>;
  const service = new WorldSyncService(
    presence as unknown as WorldPresenceStore,
    lastPositions as unknown as WorldLastPositionStore,
    characters as unknown as CharacterRepository,
    logger as unknown as StructuredLoggerService,
    config,
  );
  return { service, presence, characters, logger };
}

function walkIntent(seq: number): WorldMoveIntent {
  return {
    mapId: MAP_ID,
    seq,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yawRad: 1.25,
    locomotion: 'walk',
  };
}

describe('WorldSyncService appearance synchronization (MEL-19)', () => {
  it('resolves saved appearance on join, preserves it on move/teleport, and ignores corrupt records or DB errors', async () => {
    const { service, characters, logger } = createFixture();
    characters.findAppearanceForAccount.mockResolvedValueOnce(SAVED_APPEARANCE);

    const joined = await service.join(
      'socket-1',
      ACCOUNT,
      MAP_ID,
      1_000,
      SELECTED_CHAR_ID,
    );
    expect(characters.findAppearanceForAccount).toHaveBeenCalledWith(
      ACCOUNT.accountId,
      SELECTED_CHAR_ID,
    );
    expect(joined.initialState.appearance).toEqual(SAVED_APPEARANCE);

    const moved = await service.move('socket-1', walkIntent(1), 1_200);
    expect(moved.kind === 'broadcast' && moved.state.appearance).toEqual(
      SAVED_APPEARANCE,
    );
    const teleported = await service.teleport(
      'socket-1',
      { mapId: MAP_ID, seq: 2, target: { x: 10, z: 10 } },
      1_400,
    );
    expect(
      teleported.kind === 'teleported' && teleported.state.appearance,
    ).toEqual(SAVED_APPEARANCE);

    characters.findAppearanceForAccount.mockResolvedValueOnce({
      bodyModel: 'alien',
    });
    expect(
      (await service.join('socket-2', ACCOUNT, MAP_ID, 1_500)).initialState
        .appearance,
    ).toBeUndefined();

    characters.findAppearanceForAccount.mockRejectedValueOnce(
      new Error('db timeout'),
    );
    expect(
      (await service.join('socket-3', ACCOUNT, MAP_ID, 1_600)).initialState
        .appearance,
    ).toBeUndefined();
    expect(logger.emitEvent).toHaveBeenCalled();
  });

  it('enforces cooldown and preserves pose when updating appearance in Redis', async () => {
    const { service, characters, presence } = createFixture();
    characters.findAppearanceForAccount.mockResolvedValueOnce(SAVED_APPEARANCE);
    await service.join('socket-1', ACCOUNT, MAP_ID, 1_000, SELECTED_CHAR_ID);
    await service.move('socket-1', walkIntent(1), 1_100);
    presence.upsert.mockClear();

    characters.findAppearanceForAccount.mockResolvedValueOnce(ALT_APPEARANCE);
    await expect(
      service.updateAppearance(
        'socket-1',
        { mapId: MAP_ID, characterId: OTHER_CHAR_ID },
        1_200,
      ),
    ).resolves.toEqual({
      accountId: ACCOUNT.accountId,
      mapId: MAP_ID,
      appearance: ALT_APPEARANCE,
    });
    expect(presence.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        yawRad: 1.25,
        locomotion: 'walk',
        appearance: ALT_APPEARANCE,
      }),
      1_200,
    );
    await expect(
      service.updateAppearance(
        'socket-1',
        { mapId: MAP_ID, characterId: SELECTED_CHAR_ID },
        1_200 + APPEARANCE_SYNC_COOLDOWN_MS - 1,
      ),
    ).resolves.toBeNull();
  });

  it('fences stale async lookups and skips ghost writes after leave', async () => {
    const { service, characters, presence } = createFixture();
    await service.join('socket-1', ACCOUNT, MAP_ID, 1_000, SELECTED_CHAR_ID);
    presence.upsert.mockClear();

    const firstDeferred = createDeferredAppearance();
    const secondDeferred = createDeferredAppearance();
    characters.findAppearanceForAccount
      .mockReturnValueOnce(firstDeferred.promise)
      .mockReturnValueOnce(secondDeferred.promise);
    const first = service.updateAppearance(
      'socket-1',
      { mapId: MAP_ID, characterId: SELECTED_CHAR_ID },
      1_200,
    );
    const second = service.updateAppearance(
      'socket-1',
      { mapId: MAP_ID, characterId: OTHER_CHAR_ID },
      1_200 + APPEARANCE_SYNC_COOLDOWN_MS,
    );
    secondDeferred.resolve(ALT_APPEARANCE);
    firstDeferred.resolve(SAVED_APPEARANCE);
    await expect(second).resolves.toMatchObject({ appearance: ALT_APPEARANCE });
    await expect(first).resolves.toBeNull();

    presence.upsert.mockClear();
    const leaveDeferred = createDeferredAppearance();
    characters.findAppearanceForAccount.mockReturnValueOnce(
      leaveDeferred.promise,
    );
    const ghost = service.updateAppearance(
      'socket-1',
      { mapId: MAP_ID, characterId: SELECTED_CHAR_ID },
      1_200 + APPEARANCE_SYNC_COOLDOWN_MS * 2,
    );
    await service.leave('socket-1');
    leaveDeferred.resolve(SAVED_APPEARANCE);
    await expect(ghost).resolves.toBeNull();
    expect(presence.upsert).not.toHaveBeenCalled();
  });
});
