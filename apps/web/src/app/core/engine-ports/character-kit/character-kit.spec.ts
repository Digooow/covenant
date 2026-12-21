import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import { resolveCharacterKitLoadout } from '@covenant/shared';
import { createCharacterAvatar, prepareKitMeshes } from './character-avatar.assembler';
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
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const container = fakeContainer();
    const loadContainer = vi.fn(() => Promise.resolve(container));
    try {
      const assets = createCharacterKitAssets(scene, loadContainer);
      const first = assets.load('/assets/game/models/kit/chr_kit_body_male.glb');
      const second = assets.load('/assets/game/models/kit/chr_kit_body_male.glb');
      expect(first).toBe(second);
      await first;
      expect(loadContainer).toHaveBeenCalledTimes(1);
      assets.dispose();
      expect(container.dispose).toHaveBeenCalledTimes(1);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('plays the animations inside a Tripo-rigged hero without loading the kit clips', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const clip = (name: string) => ({ name, stop: vi.fn(), start: vi.fn(), speedRatio: 1 });
    const idle = clip('local:idle');
    const walk = clip('local:walk');
    const entries = {
      rootNodes: [],
      skeletons: [],
      animationGroups: [idle, walk],
      dispose: vi.fn(),
    };
    const container = { instantiateModelsToScene: vi.fn(() => entries), dispose: vi.fn() };
    const loadContainer = vi.fn(() => Promise.resolve(container as unknown as AssetContainer));
    const assets = createCharacterKitAssets(scene, loadContainer);
    const look = resolveCharacterKitLoadout(
      {
        bodyModel: 'male',
        skinTone: 'ochre',
        hairStyle: 'short',
        hairColor: 'obsidian',
        outfitStyle: 'original',
        heroModel: 'aventureiro-a',
      },
      'world',
    );
    const avatar = await createCharacterAvatar(assets, 'local', look);
    expect(loadContainer).toHaveBeenCalledTimes(1);
    avatar.play('walk', false);
    expect(walk.start).toHaveBeenCalledTimes(1);
    avatar.play('sprint', false, 1.1);
    expect(idle.start).toHaveBeenCalledTimes(1);
    avatar.play('jump', false);
    expect(walk.stop).toHaveBeenCalled();
    expect(idle.start).toHaveBeenCalledTimes(1);
    scene.dispose();
    engine.dispose();
  });

  it('tints skin and hair and keeps baked occlusion colors opaque', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const skin = CreateBox('skin-part', {}, scene);
    skin.material = new PBRMaterial('local:skin', scene);
    skin.hasVertexAlpha = true;
    const cloth = CreateBox('cloth-part', {}, scene);
    cloth.material = new PBRMaterial('local:MI_Peasant', scene);
    cloth.hasVertexAlpha = true;
    prepareKitMeshes([skin, cloth], { skinColorHex: '#c98b5b', hairColorHex: '#2d150f' });
    expect(skin.hasVertexAlpha).toBe(false);
    expect(cloth.hasVertexAlpha).toBe(false);
    const albedo = (skin.material as PBRMaterial).albedoColor;
    expect(albedo.r).toBeGreaterThan(albedo.b);
    expect((cloth.material as PBRMaterial).albedoColor.asArray()).toEqual([1, 1, 1]);
    scene.dispose();
    engine.dispose();
  });
});
