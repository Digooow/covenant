import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_CHARACTER_KIT_LOOK } from '@covenant/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORLD_SANDBOX_MOUNTER } from '../../../core/engine-ports/world-sandbox.port';
import { QualityStore } from '../../../core/stores/quality.store';
import { WorldSandboxPageComponent } from '../world-sandbox-page.component';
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
});
