import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_CHARACTER_KIT_LOOK } from '@covenant/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterHologramSceneOptions } from '../../../core/engine-ports/avatar-stage.port';
import { mountCharacterHologramScene } from './character-hologram-babylon.renderer';

function makeCanvas(): HTMLCanvasElement {
  return {
    width: 300,
    height: 300,
    clientWidth: 300,
    clientHeight: 300,
    style: {},
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }),
  } as unknown as HTMLCanvasElement;
}

function makeOptions(stageStyle: 'pavilion' | 'hologram'): CharacterHologramSceneOptions {
  return {
    canvas: makeCanvas(),
    tier: 'balanced',
    stageStyle,
    look: DEFAULT_CHARACTER_KIT_LOOK,
    originKey: 'settler',
    autoRotate: true,
    reducedMotion: false,
    onLowFps: vi.fn(),
    onContextLost: vi.fn(),
    onMediaStateChange: vi.fn(),
  };
}

describe('mountCharacterHologramScene', () => {
  let engine: NullEngine;
  let scene: Scene;
  let camera: FreeCamera;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    camera = new FreeCamera('cam', new Vector3(0, 1, -4), scene);
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 11),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (!scene.isDisposed) scene.dispose();
    engine.dispose();
  });

  it('mounts pavilion with contact shadow, updates look/origin/clip, and disposes idempotently', async () => {
    const showLook = vi.fn().mockResolvedValue(undefined);
    const engineDisposeSpy = vi.spyOn(engine, 'dispose');
    const sceneDisposeSpy = vi.spyOn(scene, 'dispose');

    const controller = await mountCharacterHologramScene(makeOptions('pavilion'), {
      createStage: () => ({ engine, scene, camera }),
      showLook,
    });

    expect(scene.meshes.some((m) => m.name.includes('shadow'))).toBe(true);
    controller.setLook({ ...DEFAULT_CHARACTER_KIT_LOOK, bodyModel: 'female' });
    controller.setOriginKey('highlands');
    controller.selectAnimation(0);
    expect(showLook).toHaveBeenCalledTimes(2);

    controller.dispose();
    controller.dispose();
    expect(sceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(engineDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('forwards engine context/device loss observable to onContextLost and cleans up on dispose', async () => {
    const options = makeOptions('hologram');
    const controller = await mountCharacterHologramScene(options, {
      createStage: () => ({ engine, scene, camera }),
      showLook: vi.fn().mockResolvedValue(undefined),
    });

    engine.onContextLostObservable.notifyObservers(engine);
    expect(options.onContextLost).toHaveBeenCalledTimes(1);

    controller.dispose();
    engine.onContextLostObservable.notifyObservers(engine);
    expect(options.onContextLost).toHaveBeenCalledTimes(1);
  });

  it('disposes scene and engine if stage setup throws before returning the controller', async () => {
    const engineDisposeSpy = vi.spyOn(engine, 'dispose');
    const sceneDisposeSpy = vi.spyOn(scene, 'dispose');

    await expect(
      mountCharacterHologramScene(makeOptions('hologram'), {
        createStage: () => ({ engine, scene, camera }),
        addLights: () => {
          throw new Error('shader-compile-failed');
        },
      }),
    ).rejects.toThrow('shader-compile-failed');

    expect(sceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(engineDisposeSpy).toHaveBeenCalledTimes(1);
  });
});
