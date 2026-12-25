import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_CHARACTER_KIT_LOOK } from '@covenant/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import { WORLD_SANDBOX_MOUNTER } from '../../../core/engine-ports/world-sandbox.port';
import { QualityStore } from '../../../core/stores/quality.store';
import { WorldSandboxPageComponent } from '../world-sandbox-page.component';
import { createLocalAvatarSlot } from './local-avatar.slot';
import { createWorldFpsWatchdog } from './world-fps-watchdog';
import { mountWorldSandboxScene } from './world-sandbox.renderer';
import type { WorldSyncStore } from './world-sync.store';
import type { WorldTouchInputStore } from './world-touch-input.store';

function createMountOptions() {
  const canvas = document.createElement('canvas');
  return {
    canvas,
    mapId: 'porto-alvor' as const,
    touchInput: {
      consume: () => ({
        forward: 0,
        right: 0,
        run: false,
        sprint: false,
        jump: false,
        crouch: false,
        dodge: false,
      }),
    } as unknown as WorldTouchInputStore,
    tier: 'lite' as const,
    coarsePointer: false,
    reducedMotion: false,
    look: DEFAULT_CHARACTER_KIT_LOOK,
    sync: {} as unknown as WorldSyncStore,
    onContextLost: vi.fn(),
    staminaMax: 100,
    onStaminaChange: vi.fn(),
  };
}

describe('mountWorldSandboxScene cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('disposes scene and engine when enableStageHavokPhysics rejects', async () => {
    const engine = new NullEngine();
    const engineDisposeSpy = vi.spyOn(engine, 'dispose');
    const engineStopSpy = vi.spyOn(engine, 'stopRenderLoop');
    const sceneDisposeSpy = vi.spyOn(Scene.prototype, 'dispose');

    await expect(
      mountWorldSandboxScene(createMountOptions(), {
        createEngine: () => engine as unknown as Engine,
        enablePhysics: () => Promise.reject(new Error('havok-wasm-init-failed')),
      }),
    ).rejects.toThrow('havok-wasm-init-failed');

    expect(engineStopSpy).toHaveBeenCalled();
    expect(sceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(engineDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('disposes partial world resources, scene, and engine when glb avatar loading fails', async () => {
    const engine = new NullEngine();
    const engineDisposeSpy = vi.spyOn(engine, 'dispose');
    const sceneDisposeSpy = vi.spyOn(Scene.prototype, 'dispose');
    const groundDisposeSpy = vi.fn();
    const characterDisposeSpy = vi.fn();

    await expect(
      mountWorldSandboxScene(createMountOptions(), {
        createEngine: () => engine as unknown as Engine,
        enablePhysics: () => Promise.resolve(),
        createGround: () => ({ follow: vi.fn(), dispose: groundDisposeSpy }),
        createCharacter: () => ({ dispose: characterDisposeSpy }) as never,
        loadLocalAvatar: () => Promise.reject(new Error('glb-load-failed')),
      }),
    ).rejects.toThrow('glb-load-failed');

    expect(characterDisposeSpy).toHaveBeenCalledTimes(1);
    expect(groundDisposeSpy).toHaveBeenCalledTimes(1);
    expect(sceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(engineDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('disposes ground, scene, and engine when createCharacter throws (MEL-75)', async () => {
    const engine = new NullEngine();
    const engineDisposeSpy = vi.spyOn(engine, 'dispose');
    const sceneDisposeSpy = vi.spyOn(Scene.prototype, 'dispose');
    const groundDisposeSpy = vi.fn();

    await expect(
      mountWorldSandboxScene(createMountOptions(), {
        createEngine: () => engine as unknown as Engine,
        enablePhysics: () => Promise.resolve(),
        createGround: () => ({ follow: vi.fn(), dispose: groundDisposeSpy }),
        createCharacter: () => {
          throw new Error('character-controller-failed');
        },
      }),
    ).rejects.toThrow('character-controller-failed');

    expect(groundDisposeSpy).toHaveBeenCalledTimes(1);
    expect(sceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(engineDisposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('WorldSandboxPageComponent mount error handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs sanitized error name and marks sceneState as failed when mounter rejects', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const canvas = document.createElement('canvas');

    TestBed.configureTestingModule({
      imports: [WorldSandboxPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: QualityStore,
          useValue: {
            tier: () => 'balanced',
            coarsePointer: () => false,
            reducedMotion: () => false,
            profile: () => ({ webgl2Supported: true }),
          },
        },
        {
          provide: WORLD_SANDBOX_MOUNTER,
          useValue: () =>
            Promise.reject(new TypeError('sensitive-url https://secret.internal/token=abc')),
        },
      ],
    });

    const fixture = TestBed.createComponent(WorldSandboxPageComponent);
    const component = fixture.componentInstance as unknown as {
      mountScene: (el: HTMLCanvasElement) => Promise<void>;
      sceneState: () => string;
    };
    await component.mountScene(canvas);
    TestBed.inject(HttpTestingController).verify();

    expect(component.sceneState()).toBe('failed');
    expect(warnSpy).toHaveBeenCalledWith('[WorldSandbox] Falha ao montar cena 3D (TypeError).');
    expect(warnSpy.mock.calls[0]?.[0]).not.toContain('sensitive-url');
  });

  it('ignores suspension frame spikes above 1000ms in FPS watchdog', () => {
    const downgradeSpy = vi.fn();
    const watchdog = createWorldFpsWatchdog({
      baseScalingLevel: 1,
      applyScalingLevel: vi.fn(),
      onDowngradeTier: downgradeSpy,
    });

    watchdog.recordFrame(16, 1_000);
    watchdog.recordFrame(16, 10_000);
    for (let t = 10_500; t <= 22_000; t += 500) {
      watchdog.recordFrame(5_000, t);
    }

    expect(downgradeSpy).not.toHaveBeenCalled();
  });

  it('disposes late CharacterKitAssets container cleanly if disposed mid-flight', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const disposeSpy = vi.fn();
    let resolveContainer!: (c: { dispose: () => void }) => void;
    const assets = createCharacterKitAssets(
      scene,
      () =>
        new Promise((resolve) => {
          resolveContainer = resolve as never;
        }) as never,
    );

    const pending = assets.load('/late.glb');
    assets.dispose();
    resolveContainer({ dispose: disposeSpy });

    await expect(pending).rejects.toThrow(/Scene disposed/i);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(typeof createLocalAvatarSlot).toBe('function');
    scene.dispose();
    engine.dispose();
  });
});
