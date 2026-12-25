import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CharacterKitLook,
  type WorldMapLayout,
  type WorldPlanarPoint,
  wrapPosition,
} from '@covenant/shared';
import type {
  LocalAvatarFrame,
  WorldSandboxSceneController,
} from '../../../core/engine-ports/world-sandbox.port';
import type { WorldFrameParts } from './world-frame-step';
import { type WorldPerfProbe, createWorldPerfProbe } from './world-perf-probe';

export interface WorldMountCleanupHandles {
  readonly engine: Engine;
  readonly scene: Scene;
  world:
    | (Pick<WorldFrameParts, 'remotes' | 'ground' | 'character' | 'local'> & {
        readonly kit: { readonly dispose: () => void };
      })
    | null;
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
  ultra: 2,
};

export function createWorldEngine(
  canvas: HTMLCanvasElement,
  tier: 'lite' | 'balanced' | 'ultra',
  engineCtor: new (
    canvas: HTMLCanvasElement,
    antialias?: boolean,
    options?: Record<string, unknown>,
  ) => Engine,
  coarsePointer = false,
): Engine {
  const highPerf = !coarsePointer && tier !== 'lite';
  // Sem antisserrilhado na tela: no equil. e no ultra o pipeline do visual (`applyWorldLook`) já
  // desenha a cena com MSAA na própria textura, e a tela só recebe um quadro pronto. Pedir MSAA
  // também na tela gastava memória e uma resolução extra por quadro sem mudar nenhum pixel.
  const engine = new engineCtor(canvas, false, {
    preserveDrawingBuffer: false,
    stencil: false,
    audioEngine: false,
    powerPreference: highPerf ? 'high-performance' : 'default',
  });
  engine.setHardwareScalingLevel(
    1 / Math.min(globalThis.devicePixelRatio || 1, MAX_HARDWARE_DPR[tier]),
  );
  return engine;
}

export function disposeWorldMountResources(handles: WorldMountCleanupHandles): void {
  handles.resizeObserver?.disconnect();
  handles.engine.stopRenderLoop();
  handles.perfProbe?.dispose();
  handles.look?.dispose();
  handles.playerInput?.dispose();
  handles.suspension?.dispose();
  if (handles.world) {
    handles.world.remotes.dispose();
    handles.world.ground.dispose();
    handles.world.character.dispose();
    handles.world.local.dispose();
    handles.world.kit.dispose();
  }
  handles.scene.dispose();
  handles.engine.dispose();
}

export function createMountCleanupHandles(engine: Engine, scene: Scene): WorldMountCleanupHandles {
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
    dispose: () => disposeWorldMountResources(handles),
  };
}
