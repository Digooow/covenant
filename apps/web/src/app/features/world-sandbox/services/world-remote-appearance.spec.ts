import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type CharacterAppearance,
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarState,
} from '@covenant/shared';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import { createRemoteAvatarsView } from './remote-avatars.view';
import { WorldSyncStore } from './world-sync.store';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '550e8400-e29b-41d4-a716-446655440301';

const FIRST_APPEARANCE: CharacterAppearance = {
  bodyModel: 'female',
  skinTone: 'sand',
  hairStyle: 'long',
  hairColor: 'copper',
  outfitStyle: 'cloak',
  outfitColor: 'slate',
};

const SECOND_APPEARANCE: CharacterAppearance = {
  ...FIRST_APPEARANCE,
  bodyModel: 'male',
  hairStyle: 'braid',
  outfitStyle: 'vest',
};

function avatarState(overrides?: Partial<WorldAvatarState>): WorldAvatarState {
  return {
    accountId: ACCOUNT_ID,
    username: 'Elena',
    mapId: 'porto-alvor',
    seq: 1,
    position: { x: 3, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'idle',
    serverTimeMs: 100,
    ...overrides,
  };
}

describe('RemoteAvatarsView appearance (MEL-19)', () => {
  it('uses the synced appearance and reloads the avatar kit when appearance changes', () => {
    const load = vi.fn<(url: string) => Promise<never>>(() => new Promise<never>(() => undefined));
    const view = createRemoteAvatarsView({ load, scene: {} } as unknown as CharacterKitAssets);
    const base = {
      accountId: ACCOUNT_ID,
      username: 'Elena',
      position: { x: 1, y: 0, z: 2 },
      yawRad: 0.5,
      locomotion: 'idle' as const,
    };

    view.render([{ ...base, appearance: FIRST_APPEARANCE }], false);
    const firstUrls = load.mock.calls.map(([url]) => url);
    expect(firstUrls.some((url) => url.includes('/kit/world/chr_kit_body_female.glb'))).toBe(true);
    expect(firstUrls.some((url) => url.includes('outfit_ranger-female'))).toBe(true);

    const beforeSwap = load.mock.calls.length;
    view.render([{ ...base, appearance: SECOND_APPEARANCE }], false);
    const swapUrls = load.mock.calls.slice(beforeSwap).map(([url]) => url);
    expect(swapUrls.some((url) => url.includes('/kit/world/chr_kit_body_male.glb'))).toBe(true);
    view.dispose();
  });
});

describe('WorldSyncStore appearance (MEL-19)', () => {
  it('tracks synced remote appearance across snapshot and avatar-appearance events', () => {
    TestBed.configureTestingModule({
      providers: [WorldSyncStore, { provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const store = TestBed.inject(WorldSyncStore);
    vi.spyOn(
      store as unknown as { openSocket: () => Promise<void> },
      'openSocket',
    ).mockResolvedValue(undefined);
    const emit = vi.fn();
    store.connect('porto-alvor', CHARACTER_ID, 'look-1');
    Object.assign(store, {
      socket: { connected: true, emit, disconnect: vi.fn() },
      spawned: true,
    });

    store.handleSnapshot(
      {
        mapId: 'porto-alvor',
        serverTimeMs: 1,
        avatars: [avatarState({ appearance: FIRST_APPEARANCE })],
      },
      0,
    );
    expect(store.sampleRemoteAvatars(10_000)[0]?.appearance).toEqual(FIRST_APPEARANCE);

    store.handleAvatarAppearance({
      accountId: ACCOUNT_ID,
      mapId: 'atlas',
      appearance: SECOND_APPEARANCE,
    });
    expect(store.sampleRemoteAvatars(10_000)[0]?.appearance).toEqual(FIRST_APPEARANCE);

    store.handleAvatarAppearance({
      accountId: ACCOUNT_ID,
      mapId: 'porto-alvor',
      appearance: SECOND_APPEARANCE,
    });
    expect(store.sampleRemoteAvatars(10_000)[0]?.appearance).toEqual(SECOND_APPEARANCE);

    store.syncAppearance(CHARACTER_ID, 'look-1');
    expect(emit).not.toHaveBeenCalled();

    store.syncAppearance(CHARACTER_ID, 'look-2');
    expect(emit).toHaveBeenCalledWith(WORLD_SYNC_SOCKET_EVENTS.APPEARANCE_UPDATE, {
      mapId: 'porto-alvor',
      characterId: CHARACTER_ID,
    });
  });
});
