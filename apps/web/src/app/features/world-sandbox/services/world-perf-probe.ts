import type { Engine } from '@babylonjs/core/Engines/engine';
import { EngineInstrumentation } from '@babylonjs/core/Instrumentation/engineInstrumentation';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { Scene } from '@babylonjs/core/scene';
import {
  type WorldPerfBackend,
  WorldPerfFrameRing,
  type WorldPerfNetworkMetrics,
  type WorldPerfSnapshot,
  detectWorldPerfBottleneck,
  roundPerf,
} from '../../../core/engine-ports/world-perf.port';
import type { WorldStreamerPerfStats } from './world-chunk-streamer';

const BYTES_PER_MIB = 1024 * 1024;
const BYTES_PER_RGBA_MIP = 4 * 1.33;
const BYTES_PER_VERTEX_EST = 48;
const BYTES_PER_INDEX_EST = 4;

interface PerformanceWithMemory extends Performance {
  readonly memory?: {
    readonly usedJSHeapSize: number;
    readonly jsHeapSizeLimit: number;
  };
}

interface EngineWithGlInfo {
  readonly isWebGPU?: boolean;
  readonly _gl?: WebGL2RenderingContext | WebGLRenderingContext;
  readonly captureGPUFrameTime?: (value: boolean) => void;
  readonly getGPUFrameTimeCounter?: () => { readonly current: number };
}

export interface WorldPerfProbe {
  readonly recordLogicMs: (ms: number) => void;
  readonly recordWorldBuildMs: (ms: number) => void;
  readonly snapshot: () => WorldPerfSnapshot;
  readonly resetSession: () => void;
  readonly dispose: () => void;
}

const EMPTY_STREAMER_STATS: WorldStreamerPerfStats = {
  loadedChunks: 0,
  farTiles: 0,
  sceneryObjects: 0,
  chunkBuildsTotal: 0,
  lastChunkMs: 0,
  maxChunkMs: 0,
  lastColliderMs: 0,
  lastFarTileMs: 0,
};

const EMPTY_NETWORK: WorldPerfNetworkMetrics = {
  remotePlayers: 0,
  messagesPerSec: 0,
  latencyMs: null,
};

function readGpuRendererLabel(engine: Engine): string {
  const gl = (engine as unknown as EngineWithGlInfo)._gl;
  if (!gl) return 'indisponível';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof raw === 'string' && raw.trim() ? raw.trim() : 'WebGL2';
  } catch {
    return 'WebGL2';
  }
}

function estimateSceneMemoryMb(scene: Scene): {
  readonly texturesMb: number;
  readonly geometryMb: number;
} {
  let textureBytes = 0;
  for (const tex of scene.textures) {
    const size = tex.getSize();
    const layers = Math.max(1, tex.getInternalTexture()?.depth ?? 1);
    textureBytes += size.width * size.height * layers * BYTES_PER_RGBA_MIP;
  }
  let geometryBytes = 0;
  for (const mesh of scene.meshes) {
    geometryBytes +=
      mesh.getTotalVertices() * BYTES_PER_VERTEX_EST +
      mesh.getTotalIndices() * BYTES_PER_INDEX_EST;
  }
  return {
    texturesMb: roundPerf(textureBytes / BYTES_PER_MIB, 1),
    geometryMb: roundPerf(geometryBytes / BYTES_PER_MIB, 1),
  };
}

function readJsHeapMemory(): {
  readonly usedMb: number | null;
  readonly limitMb: number | null;
} {
  const mem = (globalThis.performance as PerformanceWithMemory).memory;
  if (!mem) return { usedMb: null, limitMb: null };
  return {
    usedMb: roundPerf(mem.usedJSHeapSize / BYTES_PER_MIB, 1),
    limitMb: roundPerf(mem.jsHeapSizeLimit / BYTES_PER_MIB, 1),
  };
}

interface SnapshotContext {
  readonly scene: Scene;
  readonly ring: WorldPerfFrameRing;
  readonly engineInst: EngineInstrumentation | null;
  readonly sceneInst: SceneInstrumentation;
  readonly renderer: string;
  readonly backend: WorldPerfBackend;
  readonly readGroundStats: () => WorldStreamerPerfStats | undefined;
  readonly readNetworkMetrics: () => WorldPerfNetworkMetrics | undefined;
  readonly readSlices: () => { readonly logicMs: number; readonly worldBuildMs: number };
}

function buildProbeSnapshot(ctx: SnapshotContext): WorldPerfSnapshot {
  const ground = ctx.readGroundStats() ?? EMPTY_STREAMER_STATS;
  const network = ctx.readNetworkMetrics() ?? EMPTY_NETWORK;
  const slices = ctx.readSlices();
  const physicsMs = roundPerf(ctx.sceneInst.physicsTimeCounter.current);
  const gpuSubmitMs = roundPerf(ctx.sceneInst.renderTimeCounter.current);
  const totalCpuMs = roundPerf(ctx.sceneInst.frameTimeCounter.current);
  const gpuNs = ctx.engineInst?.gpuFrameTimeCounter.current ?? 0;
  const gpuFrameMs = gpuNs > 0 ? roundPerf(gpuNs / 1_000_000) : null;
  const heap = readJsHeapMemory();
  const vram = estimateSceneMemoryMb(ctx.scene);
  return {
    frames: ctx.ring.stats(performance.now()),
    cpu: {
      totalMs: totalCpuMs,
      physicsMs,
      logicMs: roundPerf(slices.logicMs),
      worldBuildMs: roundPerf(slices.worldBuildMs),
      gpuSubmitMs,
      chunkLastMs: roundPerf(ground.lastChunkMs),
      chunkMaxMs: roundPerf(ground.maxChunkMs),
      farTileLastMs: roundPerf(ground.lastFarTileMs),
      colliderLastMs: roundPerf(ground.lastColliderMs),
    },
    workers: [],
    gpu: {
      frameMs: gpuFrameMs,
      drawCalls: Math.round(ctx.sceneInst.drawCallsCounter.current),
      activeMeshes: ctx.scene.getActiveMeshes().length,
      triangles: Math.floor(ctx.scene.getActiveIndices() / 3),
      textures: ctx.scene.textures.length,
      renderer: ctx.renderer,
      backend: ctx.backend,
    },
    memory: {
      jsHeapUsedMb: heap.usedMb,
      jsHeapLimitMb: heap.limitMb,
      estTexturesMb: vram.texturesMb,
      estGeometryMb: vram.geometryMb,
      sceneObjects: ctx.scene.meshes.length,
    },
    world: {
      loadedChunks: ground.loadedChunks,
      farTiles: ground.farTiles,
      sceneryObjects: ground.sceneryObjects,
      chunkBuildsTotal: ground.chunkBuildsTotal,
    },
    network,
    bottleneck: detectWorldPerfBottleneck(totalCpuMs, gpuFrameMs),
  };
}

export function createWorldPerfProbe(params: {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly readGroundStats: () => WorldStreamerPerfStats | undefined;
  readonly readNetworkMetrics: () => WorldPerfNetworkMetrics | undefined;
}): WorldPerfProbe {
  const { engine, scene, readGroundStats, readNetworkMetrics } = params;
  const ring = new WorldPerfFrameRing();
  const hasCanvas = engine.getRenderingCanvas() !== null;
  const glEngine = engine as unknown as EngineWithGlInfo;
  const backend: WorldPerfBackend = glEngine.isWebGPU ? 'WebGPU' : 'WebGL2';
  const renderer = readGpuRendererLabel(engine);

  const supportsGpuTimer =
    hasCanvas &&
    typeof glEngine.captureGPUFrameTime === 'function' &&
    typeof glEngine.getGPUFrameTimeCounter === 'function';
  let engineInst: EngineInstrumentation | null = null;
  if (supportsGpuTimer) {
    const candidate = new EngineInstrumentation(engine);
    try {
      candidate.captureGPUFrameTime = true;
      engineInst = candidate;
    } catch {
      candidate.dispose();
    }
  }
  const sceneInst = new SceneInstrumentation(scene);
  sceneInst.captureFrameTime = true;
  sceneInst.capturePhysicsTime = true;
  sceneInst.captureRenderTime = true;

  let logicMs = 0;
  let worldBuildMs = 0;
  let lastRenderEndMs = performance.now();
  const afterRenderObserver = scene.onAfterRenderObservable.add(() => {
    const nowMs = performance.now();
    ring.push(nowMs - lastRenderEndMs, nowMs);
    lastRenderEndMs = nowMs;
  });

  const ctx: SnapshotContext = {
    scene,
    ring,
    engineInst,
    sceneInst,
    renderer,
    backend,
    readGroundStats,
    readNetworkMetrics,
    readSlices: () => ({ logicMs, worldBuildMs }),
  };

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
    snapshot: () => buildProbeSnapshot(ctx),
    dispose: () => {
      scene.onAfterRenderObservable.remove(afterRenderObserver);
      sceneInst.dispose();
      engineInst?.dispose();
    },
  };
}
