import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery';
import '@babylonjs/core/Engines/Extensions/engine.query';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { EngineInstrumentation } from '@babylonjs/core/Instrumentation/engineInstrumentation';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { Scene } from '@babylonjs/core/scene';
import {
  type WorldGpuBreakdown,
  WorldPerfFrameRing,
  type WorldPerfNetworkMetrics,
  type WorldPerfSnapshot,
  detectWorldPerfBottleneck,
  roundPerf,
} from '../../../core/engine-ports/world-perf.port';
import { measureWorldGpuBreakdown } from './world-gpu-breakdown';
import {
  RollingMsWindow,
  attachPurePhysicsTimer,
  readPerfMemorySnapshot,
} from './world-perf-window.model';

export interface WorldStreamerPerfStats {
  readonly loadedChunks: number;
  readonly farTiles: number;
  readonly sceneryObjects: number;
  readonly chunkBuildsTotal: number;
  readonly lastChunkMs: number;
  readonly maxChunkMs: number;
  readonly lastColliderMs: number;
  readonly lastFarTileMs: number;
  /** Por anel do terreno distante: com malha/na câmera/shader pronto (e erro do shader). */
  readonly farDiagnostics?: string;
}

interface EngineWithGlInfo {
  readonly isWebGPU?: boolean;
  readonly getInfo?: () => { readonly renderer?: unknown };
  readonly getCaps?: () => { readonly timerQuery?: unknown };
  readonly captureGPUFrameTime?: (value: boolean) => void;
  readonly getGPUFrameTimeCounter?: () => { readonly current: number };
}

export interface WorldPerfProbe {
  readonly recordLogicMs: (ms: number) => void;
  readonly recordWorldBuildMs: (ms: number) => void;
  readonly snapshot: () => WorldPerfSnapshot;
  readonly resetSession: () => void;
  /** Liga ou desliga os contadores caros (timer de GPU e tempos da cena); começa desligado. */
  readonly setCapturing: (active: boolean) => void;
  /** Mede o custo de GPU de cada camada do mundo (alguns segundos; null sem timer de GPU). */
  readonly measureGpuBreakdown: () => Promise<WorldGpuBreakdown | null>;
  readonly dispose: () => void;
}

/** Nome da GPU pela API pública do Babylon (o mesmo valor que ele lê do WebGL ou do WebGPU). */
function readGpuRenderer(engine: AbstractEngine, backend: 'WebGPU' | 'WebGL2'): string {
  try {
    const renderer = (engine as unknown as EngineWithGlInfo).getInfo?.().renderer;
    return typeof renderer === 'string' && renderer.trim() ? renderer.trim() : backend;
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.debug(`[WorldPerf] Renderer da GPU indisponível (${reason}).`);
    return 'indisponível';
  }
}

function supportsGpuTimer(engine: AbstractEngine, gl: EngineWithGlInfo): boolean {
  return !(
    engine.getRenderingCanvas() === null ||
    (typeof gl.getCaps === 'function' && !gl.getCaps().timerQuery) ||
    typeof gl.captureGPUFrameTime !== 'function' ||
    typeof gl.getGPUFrameTimeCounter !== 'function'
  );
}

function attachEngineGpuTimer(engine: AbstractEngine): EngineInstrumentation | null {
  const candidate = new EngineInstrumentation(engine);
  try {
    candidate.captureGPUFrameTime = true;
    return candidate;
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.debug(`[WorldPerf] GPU timer query indisponível (${reason}).`);
    candidate.dispose();
    return null;
  }
}

/**
 * Média do último segundo (cai para o valor do quadro enquanto o primeiro segundo não fecha).
 * O `current` é um quadro só: um soluço de 20 ms num jogo a 58 FPS virava "gargalo: CPU".
 */
function steadyMs(counter: { readonly current: number; readonly lastSecAverage: number }): number {
  return counter.lastSecAverage > 0 ? counter.lastSecAverage : counter.current;
}

function buildSnapshotPayload(
  scene: Scene,
  sceneInst: SceneInstrumentation,
  engineInst: EngineInstrumentation | null,
  ring: WorldPerfFrameRing,
  info: {
    readonly renderer: string;
    readonly backend: 'WebGPU' | 'WebGL2';
    readonly ground: WorldStreamerPerfStats | undefined;
    readonly network: WorldPerfNetworkMetrics | undefined;
    readonly workers: readonly { readonly id: string; readonly busyMs: number }[];
    readonly physicsMs: number;
    readonly logicMs: number;
    readonly worldBuildMs: number;
  },
): WorldPerfSnapshot {
  const totalCpuMs = roundPerf(steadyMs(sceneInst.frameTimeCounter));
  const gpuNs = engineInst ? steadyMs(engineInst.gpuFrameTimeCounter) : 0;
  const gpuFrameMs = gpuNs > 0 ? roundPerf(gpuNs / 1_000_000) : null;
  const g: WorldStreamerPerfStats = info.ground ?? {
    loadedChunks: 0,
    farTiles: 0,
    sceneryObjects: 0,
    chunkBuildsTotal: 0,
    lastChunkMs: 0,
    maxChunkMs: 0,
    lastColliderMs: 0,
    lastFarTileMs: 0,
  };
  return {
    frames: ring.stats(performance.now()),
    cpu: {
      totalMs: totalCpuMs,
      physicsMs: roundPerf(info.physicsMs),
      logicMs: roundPerf(info.logicMs),
      worldBuildMs: roundPerf(info.worldBuildMs),
      gpuSubmitMs: roundPerf(steadyMs(sceneInst.renderTimeCounter)),
      chunkLastMs: roundPerf(g.lastChunkMs),
      chunkMaxMs: roundPerf(g.maxChunkMs),
      farTileLastMs: roundPerf(g.lastFarTileMs),
      colliderLastMs: roundPerf(g.lastColliderMs),
    },
    workers: info.workers,
    gpu: {
      frameMs: gpuFrameMs,
      drawCalls: Math.round(sceneInst.drawCallsCounter.current),
      activeMeshes: scene.getActiveMeshes().length,
      triangles: Math.floor(scene.getActiveIndices() / 3),
      textures: scene.textures.length,
      renderer: info.renderer,
      backend: info.backend,
    },
    memory: readPerfMemorySnapshot(scene),
    world: {
      loadedChunks: g.loadedChunks,
      farTiles: g.farTiles,
      sceneryObjects: g.sceneryObjects,
      chunkBuildsTotal: g.chunkBuildsTotal,
      ...(g.farDiagnostics ? { farDiagnostics: g.farDiagnostics } : {}),
    },
    network: info.network ?? { remotePlayers: 0, messagesPerSec: 0, latencyMs: null },
    bottleneck: detectWorldPerfBottleneck(totalCpuMs, gpuFrameMs),
  };
}

function describeGpu(engine: AbstractEngine): {
  readonly backend: 'WebGPU' | 'WebGL2';
  readonly renderer: string;
  readonly gpuTimerSupported: boolean;
} {
  const glEngine: EngineWithGlInfo = engine;
  const backend = glEngine.isWebGPU ? ('WebGPU' as const) : ('WebGL2' as const);
  return {
    backend,
    renderer: readGpuRenderer(engine, backend),
    gpuTimerSupported: supportsGpuTimer(engine, glEngine),
  };
}

/** Liga o timer de GPU e mede cada camada do mundo (null quando o navegador não tem o timer). */
function measureLayers(
  scene: Scene,
  setCapturing: (active: boolean) => void,
  currentInst: () => EngineInstrumentation | null,
): Promise<WorldGpuBreakdown | null> {
  setCapturing(true);
  const inst = currentInst();
  if (!inst) return Promise.resolve(null);
  return measureWorldGpuBreakdown(scene, () => inst.gpuFrameTimeCounter.current);
}

function createCaptureState(
  engine: AbstractEngine,
  scene: Scene,
  sceneInst: SceneInstrumentation,
  physicsWindow: RollingMsWindow,
  gpuTimerSupported: boolean,
) {
  let engineInst: EngineInstrumentation | null = null;
  let detachPhysics: (() => void) | null = null;
  const stopGpuTimer = (): void => {
    if (!engineInst) return;
    engineInst.captureGPUFrameTime = false;
    engineInst.dispose();
    engineInst = null;
  };
  return {
    getEngineInst: () => engineInst,
    setCapturing: (active: boolean): void => {
      sceneInst.captureFrameTime = active;
      sceneInst.captureRenderTime = active;
      if (!active) {
        detachPhysics?.();
        detachPhysics = null;
        stopGpuTimer();
        return;
      }
      detachPhysics ??= attachPurePhysicsTimer(scene, physicsWindow);
      if (gpuTimerSupported && !engineInst) engineInst = attachEngineGpuTimer(engine);
    },
    dispose: () => {
      detachPhysics?.();
      detachPhysics = null;
      stopGpuTimer();
    },
  };
}

export function createWorldPerfProbe(params: {
  readonly engine: AbstractEngine;
  readonly scene: Scene;
  readonly readGroundStats: () => WorldStreamerPerfStats | undefined;
  readonly readNetworkMetrics: () => WorldPerfNetworkMetrics | undefined;
  readonly readWorkerStats?: () => readonly { readonly id: string; readonly busyMs: number }[];
}): WorldPerfProbe {
  const { engine, scene, readGroundStats, readNetworkMetrics, readWorkerStats } = params;
  const ring = new WorldPerfFrameRing();
  const physicsWindow = new RollingMsWindow();
  const logicWindow = new RollingMsWindow();
  const worldBuildWindow = new RollingMsWindow();
  const { backend, renderer, gpuTimerSupported } = describeGpu(engine);
  const sceneInst = new SceneInstrumentation(scene);
  const capture = createCaptureState(engine, scene, sceneInst, physicsWindow, gpuTimerSupported);
  let lastRenderEndMs = performance.now();
  const afterRenderObserver = scene.onAfterRenderObservable.add(() => {
    const now = performance.now();
    ring.push(now - lastRenderEndMs, now);
    lastRenderEndMs = now;
  });

  return {
    recordLogicMs: (ms) => logicWindow.push(ms),
    recordWorldBuildMs: (ms) => worldBuildWindow.push(ms),
    resetSession: () => {
      ring.reset(performance.now());
      physicsWindow.reset();
      logicWindow.reset();
      worldBuildWindow.reset();
      lastRenderEndMs = performance.now();
    },
    setCapturing: capture.setCapturing,
    measureGpuBreakdown: () => measureLayers(scene, capture.setCapturing, capture.getEngineInst),
    snapshot: () =>
      buildSnapshotPayload(scene, sceneInst, capture.getEngineInst(), ring, {
        renderer,
        backend,
        ground: readGroundStats(),
        network: readNetworkMetrics(),
        workers: readWorkerStats?.() ?? [],
        physicsMs: physicsWindow.average(),
        logicMs: logicWindow.average(),
        worldBuildMs: worldBuildWindow.average(),
      }),
    dispose: () => {
      scene.onAfterRenderObservable.remove(afterRenderObserver);
      sceneInst.dispose();
      capture.dispose();
    },
  };
}
