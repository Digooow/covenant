import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import type { Scene } from '@babylonjs/core/scene';
import { createCharacterKitAssets } from './character-kit.assets';
import { skeletonsShareRig, unprefixedName } from './character-kit.rig';

function fakeSkeleton(names: readonly string[]): Skeleton {
  return { bones: names.map((name) => ({ name })) } as unknown as Skeleton;
}

function fakeContainer(): AssetContainer {
  return { dispose: vi.fn() } as unknown as AssetContainer;
}

describe('character kit (engine port)', () => {
  it('strips the instance prefix from node names', () => {
    expect(unprefixedName('local-avatar:pelvis')).toBe('pelvis');
    expect(unprefixedName('pelvis')).toBe('pelvis');
  });

  it('accepts only parts that share the same bone order', () => {
    const body = fakeSkeleton(['local:pelvis', 'local:spine_01', 'local:Head']);
    expect(skeletonsShareRig(body, fakeSkeleton(['pelvis', 'spine_01', 'Head']))).toBe(true);
    expect(skeletonsShareRig(body, fakeSkeleton(['pelvis', 'Head', 'spine_01']))).toBe(false);
    expect(skeletonsShareRig(body, fakeSkeleton(['pelvis', 'spine_01']))).toBe(false);
  });

  it('loads each kit file once and disposes every loaded container', async () => {
    const container = fakeContainer();
    const loadContainer = vi.fn(() => Promise.resolve(container));
    const assets = createCharacterKitAssets({} as Scene, loadContainer);
    const first = assets.load('/assets/game/models/kit/chr_kit_body_male.glb');
    const second = assets.load('/assets/game/models/kit/chr_kit_body_male.glb');
    expect(first).toBe(second);
    await first;
    expect(loadContainer).toHaveBeenCalledTimes(1);
    assets.dispose();
    expect(container.dispose).toHaveBeenCalledTimes(1);
  });
});
