import type { CharacterKitLook, HardwareTier, WorldMapId } from '@covenant/shared';
import type {
  FreeFlightSource,
  WorldMoveInputSource,
  WorldSandboxMounter,
  WorldSandboxSceneController,
} from '../../core/engine-ports/world-sandbox.port';
import type { WorldPerfStore } from '../../core/stores/world-perf.store';
import type { WorldSyncStore } from './services/world-sync.store';
import type { WorldLoadingState } from './loading-screen/world-loading.state';
import { type ActiveCharacterSync, applyPostMountState } from './world-sandbox-hud.mappers';

export { createWorldLoadingState } from './loading-screen/world-loading.state';

export interface MountWorldSandboxParams {
  readonly canvas: HTMLCanvasElement;
  readonly loadMounter: () => Promise<WorldSandboxMounter>;
  readonly mapId: WorldMapId;
  readonly touchInput: WorldMoveInputSource;
  readonly freeFlight: FreeFlightSource | undefined;
  readonly tier: HardwareTier;
  readonly coarsePointer: boolean;
  /**
   * Leitores do estado atual: a montagem é assíncrona, então são lidos no início (opções da cena)
   * e de novo no fim, para não perder o que mudou no meio (ex.: personagem ativo carregado).
   */
  readonly readReducedMotion: () => boolean;
  readonly readLook: () => CharacterKitLook;
  readonly readStaminaMax: () => number;
  readonly readSuspended: () => boolean;
  readonly readCharSync: () => ActiveCharacterSync | null;
  readonly sync: WorldSyncStore;
  readonly perf: Pick<WorldPerfStore, 'attachWorld'>;
  readonly isDisposed: () => boolean;
  readonly onContextLost: () => void;
  readonly onAutoDowngrade: () => void;
  readonly onStaminaChange: (current: number, max: number) => void;
  readonly onMounted: (controller: WorldSandboxSceneController, tier: HardwareTier) => void;
  /** Estado da cena e tela de carregamento: zerada a cada montagem, com o progresso real. */
  readonly loading: Pick<WorldLoadingState, 'set' | 'reset' | 'setState'>;
}

export async function mountWorldSandboxController(params: MountWorldSandboxParams): Promise<void> {
  params.loading.reset();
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
      reducedMotion: params.readReducedMotion(),
      look: params.readLook(),
      sync: params.sync,
      onContextLost: params.onContextLost,
      onAutoDowngrade: params.onAutoDowngrade,
      staminaMax: params.readStaminaMax(),
      onStaminaChange: params.onStaminaChange,
      onLoadProgress: params.loading.set,
    });
    if (params.isDisposed()) {
      controller.dispose();
      return;
    }
    params.onMounted(controller, params.tier);
    applyPostMountState(controller, params.perf, {
      reducedMotion: params.readReducedMotion(),
      look: params.readLook(),
      staminaMax: params.readStaminaMax(),
      suspended: params.readSuspended(),
    });
    params.loading.setState('ready');
    const charSync = params.readCharSync();
    params.sync.connect(params.mapId, charSync?.id, charSync?.lookKey);
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[WorldSandbox] Falha ao montar cena 3D (${reason}).`);
    params.loading.setState('failed');
  }
}
