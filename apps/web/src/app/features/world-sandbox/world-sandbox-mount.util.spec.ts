import {
  DEFAULT_CHARACTER_KIT_LOOK,
  DEFAULT_WORLD_MAP_ID,
  seededCharacterKitLook,
} from '@covenant/shared';
import type {
  WorldSandboxSceneController,
  WorldSandboxSceneOptions,
} from '../../core/engine-ports/world-sandbox.port';
import type { WorldSyncStore } from './services/world-sync.store';
import type { ActiveCharacterSync } from './world-sandbox-hud.mappers';
import {
  type MountWorldSandboxParams,
  WORLD_MOUNT_LIMITS,
  mountWorldSandboxController,
} from './world-sandbox-mount.util';

const CHARACTER_ID = '550e8400-e29b-41d4-a716-446655440001';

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

describe('mountWorldSandboxController', () => {
  it('applies the state that changed while the scene was mounting, not the one captured at start', async () => {
    const controller = fakeController();
    const state = {
      reducedMotion: false,
      look: DEFAULT_CHARACTER_KIT_LOOK,
      staminaMax: 100,
      suspended: false,
      charSync: null as ActiveCharacterSync | null,
    };
    const loadedLook = seededCharacterKitLook(CHARACTER_ID);
    let sceneOptions: WorldSandboxSceneOptions | null = null;
    const mount = (options: WorldSandboxSceneOptions) => {
      sceneOptions = options;
      // O personagem ativo chega enquanto a cena ainda está montando.
      state.reducedMotion = true;
      state.look = loadedLook;
      state.staminaMax = 140;
      state.suspended = true;
      state.charSync = { id: CHARACTER_ID, lookKey: 'look-carregado' };
      return Promise.resolve(controller);
    };
    const connect = vi.fn();
    const onMounted = vi.fn();
    const onState = vi.fn();
    const onProgress = vi.fn();
    const onReset = vi.fn();
    const params: MountWorldSandboxParams = {
      canvas: document.createElement('canvas'),
      loadMounter: () => Promise.resolve(mount),
      mapId: DEFAULT_WORLD_MAP_ID,
      touchInput: {} as MountWorldSandboxParams['touchInput'],
      freeFlight: undefined,
      tier: 'balanced',
      coarsePointer: false,
      readReducedMotion: () => state.reducedMotion,
      readLook: () => state.look,
      readStaminaMax: () => state.staminaMax,
      readSuspended: () => state.suspended,
      readCharSync: () => state.charSync,
      sync: { connect } as unknown as WorldSyncStore,
      perf: { attachWorld: vi.fn() },
      isDisposed: () => false,
      onContextLost: vi.fn(),
      onAutoDowngrade: vi.fn(),
      onStaminaChange: vi.fn(),
      onMounted,
      loading: { set: onProgress, reset: onReset, setState: onState, fail: vi.fn() },
    };

    await mountWorldSandboxController(params);

    expect(sceneOptions).toMatchObject({ look: DEFAULT_CHARACTER_KIT_LOOK, staminaMax: 100 });
    expect(onMounted).toHaveBeenCalledWith(controller, 'balanced');
    expect(controller.setReducedMotion).toHaveBeenLastCalledWith(true);
    expect(controller.setLook).toHaveBeenLastCalledWith(loadedLook);
    expect(controller.setStaminaMax).toHaveBeenLastCalledWith(140);
    expect(controller.setSuspended).toHaveBeenLastCalledWith(true);
    expect(connect).toHaveBeenCalledWith(DEFAULT_WORLD_MAP_ID, CHARACTER_ID, 'look-carregado');
    expect(onState).toHaveBeenCalledWith('ready');
    expect(onReset).toHaveBeenCalledTimes(1);
    const progress = { reason: 'entrada', holding: true, fraction: 0, stages: [] } as const;
    (sceneOptions as WorldSandboxSceneOptions | null)?.onLoadProgress?.(progress);
    expect(onProgress).toHaveBeenCalledWith(progress);
  });

  describe('watchdog', () => {
    afterEach(() => vi.useRealTimers());

    function stalledParams(loadMounter: MountWorldSandboxParams['loadMounter']) {
      const loading = { set: vi.fn(), reset: vi.fn(), setState: vi.fn(), fail: vi.fn() };
      const params = {
        canvas: document.createElement('canvas'),
        loadMounter,
        mapId: DEFAULT_WORLD_MAP_ID,
        tier: 'balanced',
        readReducedMotion: () => false,
        readLook: () => DEFAULT_CHARACTER_KIT_LOOK,
        readStaminaMax: () => 100,
        readSuspended: () => false,
        readCharSync: () => null,
        sync: { connect: vi.fn() } as unknown as WorldSyncStore,
        perf: { attachWorld: vi.fn() },
        isDisposed: () => false,
        onMounted: vi.fn(),
        loading,
      } as unknown as MountWorldSandboxParams;
      return { params, loading };
    }

    it('leaves the loading screen with a timeout when nothing moves for the stall window', async () => {
      vi.useFakeTimers();
      const { params, loading } = stalledParams(() => new Promise(() => undefined));
      void mountWorldSandboxController(params);
      await vi.advanceTimersByTimeAsync(WORLD_MOUNT_LIMITS.STALL_MS - 1);
      expect(loading.fail).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(loading.fail).toHaveBeenCalledWith('timeout');
    });

    it('keeps waiting while stages move and disposes a scene that arrives after the timeout', async () => {
      vi.useFakeTimers();
      const controller = fakeController();
      const pending: { finish?: (value: WorldSandboxSceneController) => void } = {};
      let report: WorldSandboxSceneOptions['onLoadProgress'];
      const mount = (options: WorldSandboxSceneOptions) => {
        report = options.onLoadProgress;
        return new Promise<WorldSandboxSceneController>((resolve) => {
          pending.finish = resolve;
        });
      };
      const { params, loading } = stalledParams(() => Promise.resolve(mount));
      const done = mountWorldSandboxController(params);
      await vi.advanceTimersByTimeAsync(WORLD_MOUNT_LIMITS.STALL_MS - 1000);
      report?.({ reason: 'entrada', holding: true, fraction: 0.1, stages: [] });
      await vi.advanceTimersByTimeAsync(WORLD_MOUNT_LIMITS.STALL_MS - 1000);
      expect(loading.fail).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(loading.fail).toHaveBeenCalledWith('timeout');
      pending.finish?.(controller);
      await done;
      expect(controller.dispose).toHaveBeenCalled();
      expect(loading.setState).not.toHaveBeenCalled();
    });

    it('reports a failed mount as an error once', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { params, loading } = stalledParams(() => Promise.reject(new Error('boom')));
      await mountWorldSandboxController(params);
      expect(loading.fail).toHaveBeenCalledWith('error');
      warn.mockRestore();
    });
  });
});
