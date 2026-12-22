import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_WORLD_MAP_ID, type HardwareTier, getWorldMapLayout } from '@covenant/shared';
import {
  WORLD_SANDBOX_MOUNTER,
  type WorldSandboxSceneController,
  type WorldSandboxSceneOptions,
} from '../../core/engine-ports/world-sandbox.port';
import { AuthStore } from '../../core/stores/auth.store';
import { QualityStore } from '../../core/stores/quality.store';
import { WorldAtlasMapLauncherComponent } from './atlas-map/world-atlas-map-launcher.component';
import { WorldPerfHudComponent } from './perf-hud/world-perf-hud.component';
import { bindChibiKeyboardInput } from './services/chibi-keyboard-input';
import { WorldSyncStore } from './services/world-sync.store';
import { WorldSandboxPageComponent } from './world-sandbox-page.component';

function keydown(code: string): KeyboardEvent {
  return new KeyboardEvent('keydown', { code, cancelable: true });
}

function fakeController(): WorldSandboxSceneController {
  return {
    setReducedMotion: vi.fn(),
    setLook: vi.fn(),
    resetCamera: vi.fn(),
    setStaminaMax: vi.fn(),
    resize: vi.fn(),
    setSuspended: vi.fn(),
    localPosition: () => null,
    dispose: vi.fn(),
  };
}

describe('Mundo minimizado (rota estacionada)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leaves WASD and space to the rest of the site while the world canvas is detached', () => {
    let attached = false;
    const keyboard = bindChibiKeyboardInput(window, () => attached);

    const parked = keydown('KeyW');
    window.dispatchEvent(parked);
    expect(parked.defaultPrevented).toBe(false);
    expect(keyboard.consume().forward).toBe(0);

    attached = true;
    const playing = keydown('KeyW');
    window.dispatchEvent(playing);
    expect(playing.defaultPrevented).toBe(true);
    expect(keyboard.consume().forward).toBe(1);
    keyboard.dispose();
  });

  it('ignores the map and perf shortcuts while their host is out of the document', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthStore, useValue: { isAdmin: () => true } },
        { provide: WorldSyncStore, useValue: { sampleRemoteAvatars: () => [] } },
      ],
    });
    const launcher = TestBed.createComponent(WorldAtlasMapLauncherComponent);
    launcher.componentRef.setInput('layout', getWorldMapLayout(DEFAULT_WORLD_MAP_ID));
    const hud = TestBed.createComponent(WorldPerfHudComponent);
    const toggle = vi.spyOn(hud.componentInstance.perf, 'toggle');
    (launcher.nativeElement as HTMLElement).remove();
    (hud.nativeElement as HTMLElement).remove();

    const mapKey = keydown('KeyM');
    launcher.componentInstance.onKeydown(mapKey);
    hud.componentInstance.onKeydown(
      new KeyboardEvent('keydown', { code: 'KeyP', ctrlKey: true, shiftKey: true }),
    );

    expect(launcher.componentInstance.open()).toBe(false);
    expect(mapKey.defaultPrevented).toBe(false);
    expect(toggle).not.toHaveBeenCalled();
  });

  it('remounts on the new tier when quality changes while the world is mounting', async () => {
    const tier = signal<HardwareTier>('balanced');
    const mountedTiers: HardwareTier[] = [];
    let releaseFirst!: () => void;
    const firstMountGate = new Promise<void>((resolve) => (releaseFirst = resolve));
    const mount = async (options: WorldSandboxSceneOptions) => {
      mountedTiers.push(options.tier);
      if (mountedTiers.length === 1) await firstMountGate;
      return fakeController();
    };
    TestBed.configureTestingModule({
      imports: [WorldSandboxPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: QualityStore,
          useValue: {
            tier,
            reducedMotion: () => false,
            coarsePointer: () => false,
            profile: () => ({ webgl2Supported: true }),
            downgradeAutoTier: vi.fn(),
          },
        },
        { provide: WORLD_SANDBOX_MOUNTER, useValue: () => Promise.resolve(mount) },
      ],
    });
    vi.spyOn(WorldSyncStore.prototype, 'connect').mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(WorldSandboxPageComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(mountedTiers).toEqual(['balanced']));
    tier.set('ultra');
    fixture.detectChanges();
    releaseFirst();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(mountedTiers).toEqual(['balanced', 'ultra']);
    });
    fixture.destroy();
  });

  it('applies the reduced motion picked while the world was still mounting', async () => {
    const reducedMotion = signal(false);
    const controller = fakeController();
    let releaseMount!: () => void;
    const mountGate = new Promise<void>((resolve) => (releaseMount = resolve));
    const mount = async () => {
      await mountGate;
      return controller;
    };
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
            reducedMotion,
            coarsePointer: () => false,
            profile: () => ({ webgl2Supported: true }),
            downgradeAutoTier: vi.fn(),
          },
        },
        { provide: WORLD_SANDBOX_MOUNTER, useValue: () => Promise.resolve(mount) },
      ],
    });
    vi.spyOn(WorldSyncStore.prototype, 'connect').mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(WorldSandboxPageComponent);
    fixture.detectChanges();
    reducedMotion.set(true);
    fixture.detectChanges();
    releaseMount();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(controller.setReducedMotion).toHaveBeenLastCalledWith(true);
    });
    fixture.destroy();
  });
});
