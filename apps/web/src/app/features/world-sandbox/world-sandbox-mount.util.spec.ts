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
      loading: { set: onProgress, reset: onReset, setState: onState },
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
    expect((sceneOptions as WorldSandboxSceneOptions | null)?.onLoadProgress).toBe(onProgress);
  });
});
