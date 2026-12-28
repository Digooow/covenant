import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CharacterKitLook,
  type WorldMapLayout,
  type WorldPlanarPoint,
  wrapPosition,
} from '@covenant/shared';
import type {
  FixedWorldObjects,
  LocalAvatarFrame,
  WorldSandboxSceneController,
} from '../../../core/engine-ports/world-sandbox.port';
import { VISTA_ENABLED } from '../vista/vista-mode';
import {
  type WorldBackendChoice,
  createWebGpuWorldEngine,
  readWorldBackendChoice,
  shouldTryWebGpu,
  worldEngineSettings,
} from './world-engine-backend';
import type { WorldFrameParts } from './world-frame-step';
import { type WorldPerfProbe, createWorldPerfProbe } from './world-perf-probe';

export interface WorldMountCleanupHandles {
  readonly engine: AbstractEngine;
  readonly scene: Scene;
  world:
    | (Pick<WorldFrameParts, 'remotes' | 'ground' | 'character' | 'local'> & {
        readonly kit: { readonly dispose: () => void };
        readonly heroXray?: { readonly dispose: () => void };
      })
    | null;
  sky?: { readonly dispose: () => void } | null;
  playerInput: { readonly dispose: () => void } | null;
  suspension: {
    readonly set: (suspended: boolean) => void;
    readonly suspended: () => boolean;
    readonly dispose: () => void;
  } | null;
  resizeObserver: ResizeObserver | null;
  perfProbe: WorldPerfProbe | null;
  look?: { readonly dispose: () => void } | null;
}

const MAX_HARDWARE_DPR: Readonly<Record<'lite' | 'balanced' | 'ultra', number>> = {
  lite: 1,
  balanced: 1.25,
  ultra: 1.25,
};

type WorldTier = 'lite' | 'balanced' | 'ultra';

/** Resolução interna do canvas pelo nível (mesma regra no WebGL2 e no WebGPU). */
export function applyWorldHardwareScaling(engine: AbstractEngine, tier: WorldTier): void {
  engine.setHardwareScalingLevel(
    1 / Math.min(globalThis.devicePixelRatio || 1, MAX_HARDWARE_DPR[tier]),
  );
}

/** Motor WebGL2 (o de sempre, e a reserva quando o WebGPU não está disponível). */
export function createWorldEngine(
  canvas: HTMLCanvasElement,
  tier: WorldTier,
  engineCtor: new (
    canvas: HTMLCanvasElement,
    antialias?: boolean,
    options?: Record<string, unknown>,
  ) => Engine,
  coarsePointer = false,
): Engine {
  const settings = worldEngineSettings(tier, coarsePointer);
  const engine = new engineCtor(canvas, settings.antialias, {
    preserveDrawingBuffer: false,
    // Tela opaca: a borda das folhas usa o alfa como cobertura (ver `world-leaf-coverage.view.ts`).
    alpha: false,
    stencil: false,
    audioEngine: false,
    powerPreference: settings.powerPreference,
    // Sem isso o Babylon guarda na memória uma cópia de cada imagem e textura (as dos modelos de
    // todos os biomas inclusive) para refazer a cena se a placa perder o contexto. O jogo já
    // remonta o mundo inteiro nesse caso (ver watchWebGlContextLost), então a cópia não serve.
    doNotHandleContextLost: true,
  });
  applyWorldHardwareScaling(engine, tier);
  engine.disablePerformanceMonitorInBackground = true;
  return engine;
}

/**
 * Com `doNotHandleContextLost` o Babylon não ouve a perda de contexto do WebGL: este ouvinte
 * avisa a página, que mostra o aviso e remonta o mundo do zero.
 */
export function watchWebGlContextLost(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  onLost: () => void,
): void {
  const handler = (event: Event) => {
    event.preventDefault();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', handler);
  engine.onDisposeObservable.addOnce(() => canvas.removeEventListener('webglcontextlost', handler));
}

export interface WorldEngineFactoryDeps {
  readonly choice?: WorldBackendChoice;
  readonly createWebGpu?: typeof createWebGpuWorldEngine;
}

/** WebGPU quando o navegador e a placa têm; senão, o WebGL2. */
export async function createWorldEngineAsync(
  canvas: HTMLCanvasElement,
  tier: WorldTier,
  engineCtor: Parameters<typeof createWorldEngine>[2],
  coarsePointer = false,
  deps: WorldEngineFactoryDeps = {},
): Promise<AbstractEngine> {
  const choice = deps.choice ?? readWorldBackendChoice(globalThis.location?.search);
  if (!VISTA_ENABLED && shouldTryWebGpu(choice, globalThis.navigator)) {
    const settings = worldEngineSettings(tier, coarsePointer);
    const gpu = await (deps.createWebGpu ?? createWebGpuWorldEngine)(canvas, settings);
    if (gpu) {
      applyWorldHardwareScaling(gpu, tier);
      gpu.disablePerformanceMonitorInBackground = true;
      return gpu;
    }
  }
  return createWorldEngine(canvas, tier, engineCtor, coarsePointer);
}

/**
 * Desativa subsistemas não usados no mundo aberto para reduzir custo por quadro na CPU.
 *
 * Não usar `ScenePerformancePriority.Intermediate` aqui: nesse modo toda malha nasce com
 * `alwaysSelectAsActiveMesh`, e o jogo manda desenhar o mundo inteiro em volta, até o que está
 * atrás da câmera. O que ele tem de útil (sem procurar malha sob o mouse e sem limpar a cor da
 * tela) está ligado à mão abaixo.
 */
export function configureWorldScene(scene: Scene): void {
  scene.skipPointerMovePicking = true;
  // Limpa cor e profundidade a cada quadro para evitar swapchain vazio/preto em WebGPU.
  scene.autoClear = true;
  scene.constantlyUpdateMeshUnderPointer = false;
  scene.particlesEnabled = false;
  scene.spritesEnabled = false;
  scene.lensFlaresEnabled = false;
  scene.probesEnabled = false;
  // As LUTs físicas da atmosfera (world-atmo-transmittance e world-atmo-sky-view, refreshRate = 0)
  // são geradas via ProceduralTexture; desligar isso deixa o céu preto e sem transmitância solar.
  scene.proceduralTexturesEnabled = true;
  scene.pointerDownPredicate = () => false;
  scene.pointerUpPredicate = () => false;
}

export function createWorldScene(
  engine: AbstractEngine,
  sceneCtor: new (engine: AbstractEngine) => Scene,
): Scene {
  try {
    const scene = new sceneCtor(engine);
    configureWorldScene(scene);
    return scene;
  } catch (error) {
    engine.dispose();
    throw error;
  }
}

export function preloadHavokAsync(disabled: boolean, load: () => Promise<unknown>): void {
  if (disabled) return;
  void load().catch((error: unknown) => {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.debug(`[WorldSandboxRenderer] Pré-carga do Havok falhou (${reason}).`);
  });
}

export function disposeWorldMountResources(handles: WorldMountCleanupHandles): void {
  handles.resizeObserver?.disconnect();
  handles.engine.stopRenderLoop();
  handles.perfProbe?.dispose();
  handles.sky?.dispose();
  handles.look?.dispose();
  handles.playerInput?.dispose();
  handles.suspension?.dispose();
  if (handles.world) {
    handles.world.heroXray?.dispose();
    handles.world.remotes.dispose();
    handles.world.ground.dispose();
    handles.world.character.dispose();
    handles.world.local.dispose();
    handles.world.kit.dispose();
  }
  handles.scene.dispose();
  handles.engine.dispose();
}

export function createMountCleanupHandles(
  engine: AbstractEngine,
  scene: Scene,
): WorldMountCleanupHandles {
  return {
    engine,
    scene,
    world: null,
    playerInput: null,
    suspension: null,
    resizeObserver: null,
    perfProbe: null,
    look: null,
  };
}

export function attachWorldPerfProbe(
  handles: WorldMountCleanupHandles,
  world: WorldFrameParts,
): WorldPerfProbe {
  const probe = createWorldPerfProbe({
    engine: world.engine,
    scene: world.scene,
    readGroundStats: () => world.ground.perfStats?.(),
    readNetworkMetrics: () => world.sync.readNetworkMetrics?.(),
    readWorkerStats: () => world.ground.workerStats?.() ?? [],
  });
  handles.perfProbe = probe;
  return probe;
}

function wrappedPlanarOf(
  layout: WorldMapLayout,
  frame: LocalAvatarFrame | null,
): WorldPlanarPoint | null {
  if (!frame) return null;
  const wrapped = wrapPosition(layout, frame.position);
  return { x: wrapped.x, z: wrapped.z };
}

function fixedObjectsOf(
  world: Pick<WorldFrameParts, 'ground' | 'layout'>,
  lastFrame: () => LocalAvatarFrame | null,
): FixedWorldObjects | undefined {
  const region = world.ground.fixedRegion;
  if (!region) return undefined;
  return {
    insideRegion: () => {
      const feet = wrappedPlanarOf(world.layout, lastFrame());
      return feet !== null && region.covers(feet.x, feet.z);
    },
    nearestTree: () => {
      const feet = wrappedPlanarOf(world.layout, lastFrame());
      return feet && region.nearestTree(feet.x, feet.z);
    },
    applyChange: region.applyChange,
    resync: region.resync,
  };
}

export function buildWorldSceneController(
  handles: WorldMountCleanupHandles,
  world: WorldFrameParts,
  actions: {
    readonly resize: () => void;
    readonly setReducedMotion: (reduced: boolean) => void;
    readonly setLook: (look: CharacterKitLook) => void;
    readonly lastFrame: () => LocalAvatarFrame | null;
  },
): WorldSandboxSceneController {
  return {
    setReducedMotion: actions.setReducedMotion,
    setLook: actions.setLook,
    resetCamera: () => world.followCamera.resetBehind(world.character.yaw),
    setStaminaMax: world.stamina.setMax,
    resize: actions.resize,
    setSuspended: (suspended) => handles.suspension?.set(suspended),
    localPosition: () => wrappedPlanarOf(world.layout, actions.lastFrame()),
    localFeet: () => {
      const frame = actions.lastFrame();
      return frame ? wrapPosition(world.layout, frame.position) : null;
    },
    localHeading: () => ({
      cameraRad: world.followCamera.heading(),
      facingRad: world.character.yaw,
    }),
    readPerfSnapshot: () => {
      if (!handles.perfProbe) throw new Error('Perf probe not attached');
      return handles.perfProbe.snapshot();
    },
    resetPerfSession: () => {
      handles.perfProbe?.resetSession();
      world.ground.resetPerf?.();
    },
    setPerfCapture: (active) => handles.perfProbe?.setCapturing(active),
    measureGpuBreakdown: () => handles.perfProbe?.measureGpuBreakdown() ?? Promise.resolve(null),
    fixedObjects: fixedObjectsOf(world, actions.lastFrame),
    dispose: () => disposeWorldMountResources(handles),
  };
}
