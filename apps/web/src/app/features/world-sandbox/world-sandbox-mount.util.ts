import type { CharacterKitLook, HardwareTier, WorldMapId } from '@covenant/shared';
import type {
  FreeFlightSource,
  WorldMoveInputSource,
  WorldSandboxMounter,
  WorldSandboxSceneController,
} from '../../core/engine-ports/world-sandbox.port';
import type { SkyLabSource } from '../../core/engine-ports/world-sky-lab.port';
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
  /** Voo livre e céu de teste do criador, lidos pelo renderer a cada quadro. */
  readonly creator:
    { readonly flight: FreeFlightSource; readonly skyLab: SkyLabSource } | undefined;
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
  readonly loading: Pick<WorldLoadingState, 'set' | 'reset' | 'setState' | 'fail'>;
}

export const WORLD_MOUNT_LIMITS = {
  /**
   * Antes da cena existir (código do motor, física, modelos), sem nenhuma etapa
   * andar por este tempo a tela de carregamento sai com o motivo em vez de ficar
   * em 0% para sempre. Depois da montagem, o próprio carregamento tem tetos.
   */
  STALL_MS: 90_000,
} as const;

/** Vigia da montagem: rearma a cada etapa nova e para quando a cena fica pronta. */
function createMountWatchdog(onStall: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const watchdog = {
    timedOut: false,
    arm: () => {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        watchdog.timedOut = true;
        onStall();
      }, WORLD_MOUNT_LIMITS.STALL_MS);
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
  return watchdog;
}

export async function mountWorldSandboxController(params: MountWorldSandboxParams): Promise<void> {
  params.loading.reset();
  const watchdog = createMountWatchdog(() => {
    console.warn(
      '[WorldSandbox] Montagem da cena 3D parada há 90 s; tela de carregamento liberada.',
    );
    params.loading.fail('timeout');
  });
  watchdog.arm();
  try {
    const mount = await params.loadMounter();
    if (params.isDisposed() || watchdog.timedOut) return;
    const controller = await mount({
      canvas: params.canvas,
      mapId: params.mapId,
      touchInput: params.touchInput,
      freeFlight: params.creator?.flight,
      skyLab: params.creator?.skyLab,
      tier: params.tier,
      coarsePointer: params.coarsePointer,
      reducedMotion: params.readReducedMotion(),
      look: params.readLook(),
      sync: params.sync,
      onContextLost: params.onContextLost,
      onAutoDowngrade: params.onAutoDowngrade,
      staminaMax: params.readStaminaMax(),
      onStaminaChange: params.onStaminaChange,
      onLoadProgress: (progress) => {
        if (watchdog.timedOut) return;
        watchdog.arm();
        params.loading.set(progress);
      },
    });
    watchdog.stop();
    if (params.isDisposed() || watchdog.timedOut) {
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
    if (!watchdog.timedOut) params.loading.fail('error');
  } finally {
    watchdog.stop();
  }
}
