import type { HardwareTier, PerfPreference, WorldPerfProfileId } from '@covenant/shared';

export type WorldPerfBottleneck = 'OK' | 'CPU' | 'GPU';
export type WorldPerfBackend = 'WebGPU' | 'WebGL2';
export type WorldPerfCpuPressure = 'nominal' | 'fair' | 'serious' | 'critical' | 'unavailable';

export interface WorldPerfNetworkMetrics {
  readonly remotePlayers: number;
  readonly messagesPerSec: number;
  readonly latencyMs: number | null;
}

export interface WorldPerfSnapshot {
  readonly frames: {
    readonly fpsCurrent: number;
    readonly fpsAvg: number;
    readonly frameAvgMs: number;
    readonly frameP95Ms: number;
    readonly frameP99Ms: number;
    readonly frameWorst5sMs: number;
    readonly framesOver33Ms: number;
    readonly framesOver50Ms: number;
    readonly totalFrames: number;
    readonly elapsedSec: number;
  };
  readonly cpu: {
    readonly totalMs: number;
    readonly physicsMs: number;
    readonly logicMs: number;
    readonly worldBuildMs: number;
    readonly gpuSubmitMs: number;
    readonly chunkLastMs: number;
    readonly chunkMaxMs: number;
    readonly farTileLastMs: number;
    readonly colliderLastMs: number;
  };
  readonly workers: readonly { readonly id: string; readonly busyMs: number }[];
  readonly gpu: {
    readonly frameMs: number | null;
    readonly drawCalls: number;
    readonly activeMeshes: number;
    readonly triangles: number;
    readonly textures: number;
    readonly renderer: string;
    readonly backend: WorldPerfBackend;
  };
  readonly memory: {
    readonly jsHeapUsedMb: number | null;
    readonly jsHeapLimitMb: number | null;
    readonly estTexturesMb: number;
    readonly estGeometryMb: number;
    readonly sceneObjects: number;
  };
  readonly world: {
    readonly loadedChunks: number;
    readonly farTiles: number;
    readonly sceneryObjects: number;
    readonly chunkBuildsTotal: number;
    /** Terreno distante por anel: com malha/na câmera/shader pronto (e erro do shader). */
    readonly farDiagnostics?: string;
  };
  readonly network: WorldPerfNetworkMetrics;
  readonly bottleneck: WorldPerfBottleneck;
}

/** Quanto uma camada do mundo custa na placa de vídeo (tempo de GPU que some ao escondê-la). */
export interface WorldGpuLayerCost {
  readonly layer: string;
  readonly meshes: number;
  readonly savedMs: number;
}

export interface WorldGpuBreakdown {
  readonly baselineMs: number;
  readonly layers: readonly WorldGpuLayerCost[];
}

export interface WorldPerfReport {
  readonly capturedAt: string;
  readonly route: string;
  readonly profile: WorldPerfProfileId;
  readonly tier: HardwareTier;
  readonly preference: PerfPreference;
  readonly machine: {
    readonly cores: number | null;
    readonly memoryGb: number | null;
    readonly dpr: number;
    readonly viewport: string;
    readonly coarsePointer: boolean;
  };
  readonly longTasksLastMin: number;
  readonly cpuPressure: WorldPerfCpuPressure;
  readonly snapshot: WorldPerfSnapshot;
  /** Última medição de GPU por camada, quando o jogador pediu uma no painel. */
  readonly gpuBreakdown?: WorldGpuBreakdown;
}

const FRAME_WINDOW_MS = 5_000;
const MAX_FRAME_WINDOW = 600;
const MAX_SESSION_SAMPLES = 4_000;
const FRAME_BUDGET_MS = 16.67;

export const roundPerf = (v: number, digits = 2): number =>
  Number.isFinite(v) ? Number(v.toFixed(digits)) : 0;

export function percentileMs(samples: readonly number[], percentile: number): number {
  if (samples.length === 0) return 0;
  const sorted = samples.slice().sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1),
  );
  return roundPerf(sorted[idx] ?? 0);
}

export function detectWorldPerfBottleneck(
  cpuTotalMs: number,
  gpuFrameMs: number | null,
  budgetMs = FRAME_BUDGET_MS,
): WorldPerfBottleneck {
  const gpuOver = gpuFrameMs !== null && gpuFrameMs > budgetMs;
  if (cpuTotalMs <= budgetMs && !gpuOver) return 'OK';
  return gpuOver && gpuFrameMs > cpuTotalMs ? 'GPU' : 'CPU';
}

export function measureWorldPerfSpan<T>(
  name: string,
  fn: () => T,
): { result: T; durationMs: number } {
  const perf = globalThis.performance;
  const start = perf.now();
  const hasMarks = typeof perf.mark === 'function' && typeof perf.measure === 'function';
  const mark = `${name}:start`;
  if (hasMarks) perf.mark(mark);
  try {
    const result = fn();
    const durationMs = perf.now() - start;
    if (hasMarks) {
      perf.measure(name, mark);
      perf.clearMarks(mark);
      perf.clearMeasures(name);
    }
    return { result, durationMs };
  } catch (error) {
    if (hasMarks) perf.clearMarks(mark);
    throw error;
  }
}

export class WorldPerfFrameRing {
  private readonly samples: { readonly atMs: number; readonly dtMs: number }[] = [];
  private readonly sessionSamplesMs: number[] = [];
  private totalFrames = 0;
  private frameSumMs = 0;
  private framesOver33Ms = 0;
  private framesOver50Ms = 0;
  private lastFrameMs = 0;
  private startedAtMs: number | null = null;

  push(dtMs: number, nowMs: number): void {
    const dt = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 5_000) : 0;
    if (dt <= 0) return;
    this.startedAtMs ??= nowMs;
    this.lastFrameMs = dt;
    this.totalFrames += 1;
    this.frameSumMs += dt;
    if (dt > 33) this.framesOver33Ms += 1;
    if (dt > 50) this.framesOver50Ms += 1;
    this.samples.push({ atMs: nowMs, dtMs: dt });
    if (this.sessionSamplesMs.length >= MAX_SESSION_SAMPLES) this.sessionSamplesMs.shift();
    this.sessionSamplesMs.push(dt);
    this.prune(nowMs);
  }

  reset(nowMs = performance.now()): void {
    this.samples.length = 0;
    this.sessionSamplesMs.length = 0;
    this.totalFrames =
      this.frameSumMs =
      this.framesOver33Ms =
      this.framesOver50Ms =
      this.lastFrameMs =
        0;
    this.startedAtMs = nowMs;
  }

  stats(nowMs = performance.now()): WorldPerfSnapshot['frames'] {
    this.prune(nowMs);
    const frameAvgMs = this.totalFrames > 0 ? this.frameSumMs / this.totalFrames : 0;
    const worst = this.samples.reduce((max, e) => Math.max(max, e.dtMs), 0);
    const elapsedSec =
      this.startedAtMs === null ? 0 : Math.max(0, (nowMs - this.startedAtMs) / 1000);
    return {
      fpsCurrent: this.lastFrameMs > 0 ? roundPerf(1000 / this.lastFrameMs, 1) : 0,
      fpsAvg: frameAvgMs > 0 ? roundPerf(1000 / frameAvgMs, 1) : 0,
      frameAvgMs: roundPerf(frameAvgMs),
      frameP95Ms: percentileMs(this.sessionSamplesMs, 95),
      frameP99Ms: percentileMs(this.sessionSamplesMs, 99),
      frameWorst5sMs: roundPerf(worst),
      framesOver33Ms: this.framesOver33Ms,
      framesOver50Ms: this.framesOver50Ms,
      totalFrames: this.totalFrames,
      elapsedSec: roundPerf(elapsedSec, 1),
    };
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - FRAME_WINDOW_MS;
    while (this.samples.length > MAX_FRAME_WINDOW || (this.samples[0]?.atMs ?? nowMs) < cutoff) {
      this.samples.shift();
    }
  }
}
