const DEFAULT_BUSY_WINDOW_MS = 1_000;
const DEFAULT_MAX_WORK_SAMPLES = 64;

interface WorkSample {
  readonly atMs: number;
  readonly durationMs: number;
}

/**
 * Janela móvel de ocupação de um Web Worker (ms executados no último segundo).
 * Compartilhada entre os pools `world-gen`, `world-scenery-batch`, `world-sim` e `world-physics`.
 */
export class WorkerBusyWindow {
  private readonly samples: WorkSample[] = [];

  constructor(
    private readonly windowMs: number = DEFAULT_BUSY_WINDOW_MS,
    private readonly maxSamples: number = DEFAULT_MAX_WORK_SAMPLES,
  ) {}

  record(durationMs: number, nowMs: number = performance.now()): void {
    const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
    if (this.samples.length >= this.maxSamples) this.samples.shift();
    this.samples.push({ atMs: nowMs, durationMs: safeDuration });
  }

  busyMs(nowMs: number = performance.now()): number {
    const cutoff = nowMs - this.windowMs;
    while (this.samples.length > 0 && (this.samples[0]?.atMs ?? nowMs) < cutoff) {
      this.samples.shift();
    }
    let total = 0;
    for (const sample of this.samples) total += sample.durationMs;
    return Number(total.toFixed(1));
  }

  reset(): void {
    this.samples.length = 0;
  }
}
