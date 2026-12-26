import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import {
  type WorldPerfProfileId,
  bucketDeviceMemoryGb,
  bucketHardwareCores,
  classifyWorldPerfProfile,
} from '@covenant/shared';
import type {
  WorldGpuBreakdown,
  WorldPerfCpuPressure,
  WorldPerfReport,
  WorldPerfSnapshot,
} from '../engine-ports/world-perf.port';
import { WebTelemetryService } from '../telemetry/web-telemetry.service';
import { QualityStore } from './quality.store';

export interface WorldPerfSamplerHandle {
  readonly read: () => WorldPerfSnapshot;
  readonly reset: () => void;
  /** Liga os contadores caros do motor (timer de GPU) só enquanto o painel está aberto. */
  readonly setCapturing?: (active: boolean) => void;
  /** Mede o custo de GPU de cada camada do mundo, no PC do jogador. */
  readonly measureGpu?: () => Promise<WorldGpuBreakdown | null>;
}

export interface WorldPerfDisposeCheck {
  readonly hasPort: boolean;
  readonly meshCount: number;
  readonly materialCount: number;
  readonly textureCount: number;
  readonly workerCount: number;
}

interface WorldPerfBridge {
  readonly getReport: () => WorldPerfReport | null;
  readonly getDisposeCheck: () => WorldPerfDisposeCheck;
  readonly reset: () => void;
  readonly open: () => void;
  readonly close: () => void;
}

type PressureObserverCtor = new (cb: (records: readonly { readonly state: string }[]) => void) => {
  observe: (source: 'cpu', options?: { sampleInterval?: number }) => Promise<void>;
  disconnect: () => void;
};

declare global {
  var __covenantWorldPerf: WorldPerfBridge | undefined;
}

function readPressureObserverCtor(): PressureObserverCtor | undefined {
  const value: unknown = Object.getOwnPropertyDescriptor(globalThis, 'PressureObserver')?.value;
  return typeof value === 'function' ? (value as PressureObserverCtor) : undefined;
}

const VALID_PRESSURES = new Set<WorldPerfCpuPressure>(['nominal', 'fair', 'serious', 'critical']);

@Injectable({ providedIn: 'root' })
export class WorldPerfStore implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);
  private readonly quality = inject(QualityStore);
  private readonly telemetry = inject(WebTelemetryService);

  private sampler: WorldPerfSamplerHandle | null = null;
  private pollHandle: ReturnType<typeof setInterval> | null = null;
  private longTaskObserver: PerformanceObserver | null = null;
  private pressureObserver: { disconnect: () => void } | null = null;
  private readonly longTaskTimestampsMs: number[] = [];
  private sessionLongTasks = 0;

  readonly visible = signal(false);
  readonly snapshot = signal<WorldPerfSnapshot | null>(null);
  readonly gpuBreakdown = signal<WorldGpuBreakdown | null>(null);
  readonly gpuMeasure = signal<'idle' | 'running' | 'unavailable'>('idle');
  readonly longTasksLastMin = signal(0);
  readonly cpuPressure = signal<WorldPerfCpuPressure>('unavailable');
  readonly profileId = computed<WorldPerfProfileId>(() => {
    const hw = this.quality.profile();
    return classifyWorldPerfProfile({
      cores: hw.hardwareConcurrency,
      memoryGb: hw.deviceMemoryGb,
      coarsePointer: hw.coarsePointer,
    });
  });

  open(): void {
    this.visible.set(true);
    this.sampler?.setCapturing?.(true);
    this.refreshNow();
    this.startPolling();
  }

  close(): void {
    this.visible.set(false);
    this.sampler?.setCapturing?.(false);
    this.stopPolling();
  }

  toggle(): void {
    if (this.visible()) this.close();
    else this.open();
  }

  attachWorld(sampler: WorldPerfSamplerHandle): void {
    this.detachWorld();
    this.sampler = sampler;
    this.sessionLongTasks = 0;
    if (!this.isBrowser) return;

    this.startObservers();
    sampler.setCapturing?.(this.visible());
    this.refreshNow();
    if (this.visible()) this.startPolling();
    globalThis.__covenantWorldPerf = {
      getReport: () => this.buildReport(),
      getDisposeCheck: () => this.getDisposeCheck(),
      reset: () => this.resetSession(),
      open: () => this.open(),
      close: () => this.close(),
    };
  }

  resetSession(): void {
    this.sessionLongTasks = 0;
    this.longTaskTimestampsMs.length = 0;
    this.longTasksLastMin.set(0);
    this.sampler?.reset();
    this.refreshNow();
  }

  detachWorld(): void {
    if (this.sampler) {
      this.flushSessionSummary(this.sampler);
      this.sampler.setCapturing?.(false);
    }
    this.sampler = null;
    this.snapshot.set(null);
    this.longTaskObserver?.disconnect();
    this.pressureObserver?.disconnect();
    this.longTaskObserver = this.pressureObserver = null;
    this.stopPolling();
    if (this.isBrowser) delete globalThis.__covenantWorldPerf;
  }

  /** O painel só atualiza a cada 250 ms enquanto está aberto e há um mundo ligado. */
  private startPolling(): void {
    if (!this.isBrowser || !this.sampler || this.pollHandle !== null) return;
    this.pollHandle = setInterval(() => this.refreshNow(), 250);
  }

  private stopPolling(): void {
    if (this.pollHandle !== null) clearInterval(this.pollHandle);
    this.pollHandle = null;
  }

  getDisposeCheck(): WorldPerfDisposeCheck {
    const snap = this.sampler?.read();
    if (!this.sampler || !snap) {
      return { hasPort: false, meshCount: 0, materialCount: 0, textureCount: 0, workerCount: 0 };
    }
    return {
      hasPort: true,
      meshCount: snap.memory.sceneObjects,
      materialCount: 0,
      textureCount: snap.gpu.textures,
      workerCount: snap.workers.length,
    };
  }

  buildReport(): WorldPerfReport | null {
    const snapshot = this.sampler?.read() ?? this.snapshot();
    if (!snapshot) return null;
    const hw = this.quality.profile();
    this.pruneLongTasks(performance.now());
    return {
      capturedAt: new Date().toISOString(),
      route: this.doc.location?.pathname || '/mundo/explorar',
      profile: this.profileId(),
      tier: hw.tier,
      preference: hw.preference,
      machine: {
        cores: hw.hardwareConcurrency,
        memoryGb: hw.deviceMemoryGb,
        dpr: Number((globalThis.devicePixelRatio || 1).toFixed(2)),
        viewport: `${globalThis.innerWidth || 0}x${globalThis.innerHeight || 0}`,
        coarsePointer: hw.coarsePointer,
      },
      longTasksLastMin: this.longTaskTimestampsMs.length,
      cpuPressure: this.cpuPressure(),
      snapshot,
      ...this.breakdownField(),
    };
  }

  private breakdownField(): { readonly gpuBreakdown?: WorldGpuBreakdown } {
    const breakdown = this.gpuBreakdown();
    return breakdown ? { gpuBreakdown: breakdown } : {};
  }

  /** Esconde uma camada por vez por menos de um segundo e mede quanto a GPU alivia. */
  async measureGpu(): Promise<void> {
    const measure = this.sampler?.measureGpu;
    if (!measure || this.gpuMeasure() === 'running') return;
    this.gpuMeasure.set('running');
    const result = await measure().catch(() => null);
    this.gpuBreakdown.set(result);
    this.gpuMeasure.set(result ? 'idle' : 'unavailable');
  }

  ngOnDestroy(): void {
    this.detachWorld();
  }

  private refreshNow(): void {
    if (!this.sampler) return;
    this.pruneLongTasks(performance.now());
    this.snapshot.set(this.sampler.read());
  }

  private flushSessionSummary(sampler: WorldPerfSamplerHandle): void {
    const { frames } = sampler.read();
    if (frames.totalFrames < 10 || frames.elapsedSec < 3) return;
    const hw = this.quality.profile();
    void this.telemetry.recordWorldPerfSession({
      profile: this.profileId(),
      coresBucket: bucketHardwareCores(hw.hardwareConcurrency),
      memoryBucketGb: bucketDeviceMemoryGb(hw.deviceMemoryGb),
      durationSec: frames.elapsedSec,
      fpsAvg: frames.fpsAvg,
      frameTimeP95Ms: frames.frameP95Ms,
      frameTimeP99Ms: frames.frameP99Ms,
      framesOver33Ms: frames.framesOver33Ms,
      framesOver50Ms: frames.framesOver50Ms,
      longTasksCount: this.sessionLongTasks,
    });
  }

  private startObservers(): void {
    if (typeof PerformanceObserver === 'function') {
      try {
        this.longTaskObserver = new PerformanceObserver((list) => {
          const now = performance.now();
          for (const entry of list.getEntries()) {
            if (entry.duration > 50) {
              this.longTaskTimestampsMs.push(now);
              this.sessionLongTasks += 1;
            }
          }
          this.pruneLongTasks(now);
        });
        this.longTaskObserver.observe({ type: 'longtask', buffered: false });
      } catch {
        this.longTaskObserver = null;
      }
    }
    const PressureCtor = readPressureObserverCtor();
    if (!PressureCtor) return;
    try {
      const obs = new PressureCtor((records) => {
        const state = records.at(-1)?.state as WorldPerfCpuPressure | undefined;
        this.cpuPressure.set(state && VALID_PRESSURES.has(state) ? state : 'unavailable');
      });
      void obs
        .observe('cpu', { sampleInterval: 2_000 })
        .catch(() => this.cpuPressure.set('unavailable'));
      this.pressureObserver = obs;
    } catch {
      this.cpuPressure.set('unavailable');
    }
  }

  private pruneLongTasks(nowMs: number): void {
    const cutoff = nowMs - 60_000;
    while ((this.longTaskTimestampsMs[0] ?? nowMs) < cutoff) this.longTaskTimestampsMs.shift();
    this.longTasksLastMin.set(this.longTaskTimestampsMs.length);
  }
}
