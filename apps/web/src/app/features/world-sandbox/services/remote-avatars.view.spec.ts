import { DEFAULT_CHARACTER_KIT_LOOK, resolveCharacterKitLoadout } from '@covenant/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import { REMOTE_AVATAR_LOD } from './local-avatar.slot';

const { createCharacterAvatar } = vi.hoisted(() => ({ createCharacterAvatar: vi.fn() }));

vi.mock('../../../core/engine-ports/character-kit/character-avatar.assembler', () => ({
  createCharacterAvatar,
}));

import { REMOTE_LOOK_RETRY, createRemoteAvatarsView } from './remote-avatars.view';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const REMOTE = {
  accountId: ACCOUNT_ID,
  username: 'remota',
  position: { x: 0, y: 0, z: 0 },
  yawRad: 0,
  locomotion: 'walk',
} as const;

function setup() {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  createCharacterAvatar.mockImplementation(() => Promise.reject(new Error('GLB quebrado')));
  const assets = { load: vi.fn(), scene: { isDisposed: false } } as unknown as CharacterKitAssets;
  const view = createRemoteAvatarsView(assets);
  const renderAt = async (ms: number) => {
    now.mockReturnValue(ms);
    view.render([REMOTE], false);
    // Uma volta de macrotarefa deixa a rejeição da montagem chegar ao catch.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };
  return { view, renderAt };
}

describe('RemoteAvatarsView (falhas de montagem)', () => {
  afterEach(() => {
    createCharacterAvatar.mockReset();
    vi.restoreAllMocks();
  });

  it('waits for the backoff instead of requesting a broken look on every frame', async () => {
    const { view, renderAt } = setup();

    await renderAt(0);
    await renderAt(16);
    await renderAt(REMOTE_LOOK_RETRY.BASE_BACKOFF_MS - 1);
    expect(createCharacterAvatar).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledTimes(1);

    await renderAt(REMOTE_LOOK_RETRY.BASE_BACKOFF_MS);
    expect(createCharacterAvatar).toHaveBeenCalledTimes(2);

    // A segunda falha dobra a espera.
    const secondFailureAt = REMOTE_LOOK_RETRY.BASE_BACKOFF_MS;
    await renderAt(secondFailureAt + REMOTE_LOOK_RETRY.BASE_BACKOFF_MS);
    expect(createCharacterAvatar).toHaveBeenCalledTimes(2);
    await renderAt(secondFailureAt + 2 * REMOTE_LOOK_RETRY.BASE_BACKOFF_MS);
    expect(createCharacterAvatar).toHaveBeenCalledTimes(3);
    view.dispose();
  });

  it('falls back to the default look after repeated failures of the same look', async () => {
    const { view, renderAt } = setup();
    let t = 0;
    for (let i = 0; i < REMOTE_LOOK_RETRY.FAILURES_BEFORE_FALLBACK; i += 1) {
      await renderAt(t);
      t += REMOTE_LOOK_RETRY.MAX_BACKOFF_MS;
    }
    const calls = createCharacterAvatar.mock.calls.length;
    expect(calls).toBe(REMOTE_LOOK_RETRY.FAILURES_BEFORE_FALLBACK);

    await renderAt(t - REMOTE_LOOK_RETRY.MAX_BACKOFF_MS + 1);
    expect(createCharacterAvatar).toHaveBeenCalledTimes(calls + 1);
    expect(createCharacterAvatar.mock.calls[calls]?.[2]).toEqual(
      resolveCharacterKitLoadout(DEFAULT_CHARACTER_KIT_LOOK, REMOTE_AVATAR_LOD),
    );
    view.dispose();
  });
});
