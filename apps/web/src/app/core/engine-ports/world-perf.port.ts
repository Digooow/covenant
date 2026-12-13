import type { HardwareTier, PerfPreference, WorldPerfProfileId } from '@covenant/shared';

export type WorldPerfBottleneck = 'OK' | 'CPU' | 'GPU';
export type WorldPerfBackend = 'WebGPU' | 'WebGL2';
export type WorldPerfCpuPressure = 'nominal' | 'fair' | 'serious' | 'critical' | 'unavailable';

export interface WorldPerfFrameStats {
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
}

export interface WorldPerfCpuSlices {
  readonly totalMs: number;
  readonly physicsMs: number;
  readonly logicMs: number;
  readonly worldBuildMs: number;
  readonly gpuSubmitMs: number;
  readonly chunkLastMs: number;
  readonly chunkMaxMs: number;
  readonly farTileLastMs: number;
  readonly colliderLastMs: number;
}

export interface WorldPerfWorkerSlice {
  readonly id: string;
  readonly busyMs: number;
}

export interface WorldPerfGpuMetrics {
  readonly frameMs: number | null;
  readonly drawCalls: number;
  readonly activeMeshes: number;
  readonly triangles: number;
  readonly textures: number;
  readonly renderer: string;
  readonly backend: WorldPerfBackend;
}

export interface WorldPerfMemoryMetrics {
  readonly jsHeapUsedMb: number | null;
  readonly jsHeapLimitMb: number | null;
  readonly estTexturesMb: number;
  readonly estGeometryMb: number;
  readonly sceneObjects: number;
}

export interface WorldPerfWorldMetrics {
  readonly loadedChunks: number;
  readonly farTiles: number;
  readonly sceneryObjects: number;
  readonly chunkBuildsTotal: number;
}

export interface WorldPerfNetworkMetrics {
  readonly remotePlayers: number;
  readonly messagesPerSec: number;
  readonly latencyMs: number | null;
}

export interface WorldPerfSnapshot {
  readonly frames: WorldPerfFrameStats;
  readonly cpu: WorldPerfCpuSlices;
  readonly workers: readonly WorldPerfWorkerSlice[];
  readonly gpu: WorldPerfGpuMetrics;
  readonly memory: WorldPerfMemoryMetrics;
  readonly world: WorldPerfWorldMetrics;
  readonly network: WorldPerfNetworkMetrics;
  readonly bottleneck: WorldPerfBottleneck;
}

export interface WorldPerfMachineInfo {
  readonly cores: number | null;
  readonly memoryGb: number | null;
  readonly dpr: number;
  readonly viewport: string;
  readonly coarsePointer: boolean;
}

export interface WorldPerfReport {
  readonly capturedAt: string;
  readonly route: string;
  readonly profile: WorldPerfProfileId;
  readonly tier: HardwareTier;
  readonly preference: PerfPreference;
  readonly machine: WorldPerfMachineInfo;
  readonly longTasksLastMin: number;
  readonly cpuPressure: WorldPerfCpuPressure;
  readonly snapshot: WorldPerfSnapshot;
}

const FRAME_WINDOW_MS = 5_000;
const MAX_FRAME_WINDOW = 600;
const MAX_SESSION_PERCENTILE_SAMPLES = 4_000;
const DEFAULT_FRAME_BUDGET_MS = 16.67;

export function roundPerf(value: number, digits = 2): number {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : 0;
}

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
  budgetMs = DEFAULT_FRAME_BUDGET_MS,
): WorldPerfBottleneck {
  const gpuOver = gpuFrameMs !== null && gpuFrameMs > budgetMs;
  const cpuOver = cpuTotalMs > budgetMs;
  if (!cpuOver && !gpuOver) return 'OK';
  if (gpuOver && gpuFrameMs > cpuTotalMs) return 'GPU';
  return 'CPU';
}

export function measureWorldPerfSpan<T>(name: string, fn: () => T): { result: T; durationMs: number } {
  const perf = globalThis.performance;
  const start = perf.now();
  const hasMarks = typeof perf.mark === 'function' && typeof perf.measure === 'function';
  const startMark = `${name}:start`;
  if (hasMarks) perf.mark(startMark);
  try {
    const result = fn();
    const durationMs = perf.now() - start;
    if (hasMarks) {
      perf.measure(name, startMark);
      perf.clearMarks(startMark);
      perf.clearMeasures(name);
    }
    return { result, durationMs };
  } catch (error) {
    if (hasMarks) perf.clearMarks(startMark);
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
    const clamped = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 5_000) : 0;
    if (clamped <= 0) return;
    this.startedAtMs ??= nowMs;
    this.lastFrameMs = clamped;
    this.totalFrames += 1;
    this.frameSumMs += clamped;
    if (clamped > 33) this.framesOver33Ms += 1;
    if (clamped > 50) this.framesOver50Ms += 1;
    this.samples.push({ atMs: nowMs, dtMs: clamped });
    if (this.sessionSamplesMs.length >= MAX_SESSION_PERCENTILE_SAMPLES) {
      this.sessionSamplesMs.shift();
    }
    this.sessionSamplesMs.push(clamped);
    this.prune(nowMs);
  }

  reset(nowMs = performance.now()): void {
    this.samples.length = 0;
    this.sessionSamplesMs.length = 0;
    this.totalFrames = 0;
    this.frameSumMs = 0;
    this.framesOver33Ms = 0;
    this.framesOver50Ms = 0;
    this.lastFrameMs = 0;
    this.startedAtMs = nowMs;
  }

  stats(nowMs = performance.now()): WorldPerfFrameStats {
    this.prune(nowMs);
    const windowMs = this.samples.map((entry) => entry.dtMs);
    const frameAvgMs = this.totalFrames > 0 ? this.frameSumMs / this.totalFrames : 0;
    const worst = windowMs.reduce((max, ms) => (ms > max ? ms : max), 0);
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
    while (
      this.samples.length > MAX_FRAME_WINDOW ||
      (this.samples.length > 0 && (this.samples[0]?.atMs ?? nowMs) < cutoff)
    ) {
      this.samples.shift();
    }
  }
}
