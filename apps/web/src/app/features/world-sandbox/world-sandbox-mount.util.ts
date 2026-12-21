import type { CharacterKitLook, HardwareTier, WorldMapId } from '@covenant/shared';
import type {
  FreeFlightSource,
  WorldMoveInputSource,
  WorldSandboxMounter,
  WorldSandboxSceneController,
} from '../../core/engine-ports/world-sandbox.port';
import type { WorldPerfStore } from '../../core/stores/world-perf.store';
import type { WorldSyncStore } from './services/world-sync.store';
import { type ActiveCharacterSync, applyPostMountState } from './world-sandbox-hud.mappers';

export interface MountWorldSandboxParams {
  readonly canvas: HTMLCanvasElement;
  readonly loadMounter: () => Promise<WorldSandboxMounter>;
  readonly mapId: WorldMapId;
  readonly touchInput: WorldMoveInputSource;
  readonly freeFlight: FreeFlightSource | undefined;
  readonly tier: HardwareTier;
  readonly coarsePointer: boolean;
  readonly reducedMotion: boolean;
  readonly look: CharacterKitLook;
  readonly staminaMax: number;
  readonly suspended: boolean;
  readonly charSync: ActiveCharacterSync | null;
  readonly sync: WorldSyncStore;
  readonly perf: Pick<WorldPerfStore, 'attachWorld'>;
  readonly isDisposed: () => boolean;
  readonly onContextLost: () => void;
  readonly onAutoDowngrade: () => void;
  readonly onStaminaChange: (current: number, max: number) => void;
  readonly onMounted: (controller: WorldSandboxSceneController, tier: HardwareTier) => void;
  readonly onState: (state: 'ready' | 'failed') => void;
}

export async function mountWorldSandboxController(params: MountWorldSandboxParams): Promise<void> {
  try {
    const mount = await params.loadMounter();
    if (params.isDisposed()) return;
    const controller = await mount({
      canvas: params.canvas,
      mapId: params.mapId,
      touchInput: params.touchInput,
      freeFlight: params.freeFlight,
      tier: params.tier,
      coarsePointer: params.coarsePointer,
      reducedMotion: params.reducedMotion,
      look: params.look,
      sync: params.sync,
      onContextLost: params.onContextLost,
      onAutoDowngrade: params.onAutoDowngrade,
      staminaMax: params.staminaMax,
      onStaminaChange: params.onStaminaChange,
    });
    if (params.isDisposed()) {
      controller.dispose();
      return;
    }
    params.onMounted(controller, params.tier);
    applyPostMountState(controller, params.perf, {
      reducedMotion: params.reducedMotion,
      look: params.look,
      staminaMax: params.staminaMax,
      suspended: params.suspended,
    });
    params.onState('ready');
    params.sync.connect(params.mapId, params.charSync?.id, params.charSync?.lookKey);
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[WorldSandbox] Falha ao montar cena 3D (${reason}).`);
    params.onState('failed');
  }
}
