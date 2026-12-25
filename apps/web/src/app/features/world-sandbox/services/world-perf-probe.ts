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

const BYTES_PER_MIB = 1024 * 1024;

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

function bufferKey(buffer: unknown): object | null {
  return buffer && typeof buffer === 'object' ? buffer : null;
}

function estimateMeshGeometryBytes(scene: Scene): number {
  let geoBytes = 0;
  const counted = new Set<object>();
  for (const mesh of scene.meshes) {
    const thinCount =
      'thinInstanceCount' in mesh && typeof mesh.thinInstanceCount === 'number'
        ? mesh.thinInstanceCount
        : 0;
    if (thinCount > 0) geoBytes += thinCount * 80;
    const geom =
      'geometry' in mesh
        ? (
            mesh as {
              geometry?: {
                getVertexBuffers?: () => Record<
                  string,
                  { getIsInstanced?: () => boolean; getWrapperBuffer?: () => unknown }
                >;
                getIndexBuffer?: () => unknown;
              };
            }
          ).geometry
        : undefined;
    const posBuf = bufferKey(geom?.getVertexBuffers?.()['position']?.getWrapperBuffer?.());
    const idxBuf = bufferKey(geom?.getIndexBuffer?.());
    const key = posBuf ?? idxBuf;
    if (key) {
      if (counted.has(key)) continue;
      counted.add(key);
    }
    geoBytes += mesh.getTotalVertices() * 48 + mesh.getTotalIndices() * 4;
  }
  return geoBytes;
}

function readMemorySnapshot(scene: Scene): WorldPerfSnapshot['memory'] {
  let texBytes = 0;
  for (const tex of scene.textures) {
    const { width, height } = tex.getSize();
    texBytes += width * height * Math.max(1, tex.getInternalTexture()?.depth ?? 1) * 5.32;
  }
  const geoBytes = estimateMeshGeometryBytes(scene);
  const mem = (
    globalThis.performance as Performance & {
      readonly memory?: { readonly usedJSHeapSize: number; readonly jsHeapSizeLimit: number };
    }
  ).memory;
  return {
    jsHeapUsedMb: mem ? roundPerf(mem.usedJSHeapSize / BYTES_PER_MIB, 1) : null,
    jsHeapLimitMb: mem ? roundPerf(mem.jsHeapSizeLimit / BYTES_PER_MIB, 1) : null,
    estTexturesMb: roundPerf(texBytes / BYTES_PER_MIB, 1),
    estGeometryMb: roundPerf(geoBytes / BYTES_PER_MIB, 1),
    sceneObjects: scene.meshes.length,
  };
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
      physicsMs: roundPerf(steadyMs(sceneInst.physicsTimeCounter)),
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
    memory: readMemorySnapshot(scene),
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
  const glEngine = engine as unknown as EngineWithGlInfo;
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

export function createWorldPerfProbe(params: {
  readonly engine: AbstractEngine;
  readonly scene: Scene;
  readonly readGroundStats: () => WorldStreamerPerfStats | undefined;
  readonly readNetworkMetrics: () => WorldPerfNetworkMetrics | undefined;
  readonly readWorkerStats?: () => readonly { readonly id: string; readonly busyMs: number }[];
}): WorldPerfProbe {
  const { engine, scene, readGroundStats, readNetworkMetrics, readWorkerStats } = params;
  const ring = new WorldPerfFrameRing();
  const { backend, renderer, gpuTimerSupported } = describeGpu(engine);
  let engineInst: EngineInstrumentation | null = null;
  const sceneInst = new SceneInstrumentation(scene);
  const stopGpuTimer = (): void => {
    if (!engineInst) return;
    engineInst.captureGPUFrameTime = false;
    engineInst.dispose();
    engineInst = null;
  };
  const setCapturing = (active: boolean): void => {
    sceneInst.captureFrameTime = active;
    sceneInst.capturePhysicsTime = active;
    sceneInst.captureRenderTime = active;
    if (!active) stopGpuTimer();
    else if (gpuTimerSupported && !engineInst) engineInst = attachEngineGpuTimer(engine);
  };
  let logicMs = 0;
  let worldBuildMs = 0;
  let lastRenderEndMs = performance.now();
  const afterRenderObserver = scene.onAfterRenderObservable.add(() => {
    const now = performance.now();
    ring.push(now - lastRenderEndMs, now);
    lastRenderEndMs = now;
  });

  return {
    recordLogicMs: (ms) => {
      logicMs = ms;
    },
    recordWorldBuildMs: (ms) => {
      worldBuildMs = ms;
    },
    resetSession: () => {
      ring.reset(performance.now());
      lastRenderEndMs = performance.now();
    },
    setCapturing,
    measureGpuBreakdown: () => measureLayers(scene, setCapturing, () => engineInst),
    snapshot: () =>
      buildSnapshotPayload(scene, sceneInst, engineInst, ring, {
        renderer,
        backend,
        ground: readGroundStats(),
        network: readNetworkMetrics(),
        workers: readWorkerStats?.() ?? [],
        logicMs,
        worldBuildMs,
      }),
    dispose: () => {
      scene.onAfterRenderObservable.remove(afterRenderObserver);
      sceneInst.dispose();
      stopGpuTimer();
    },
  };
}
