import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import {
  type WorldPerfProfileId,
  bucketDeviceMemoryGb,
  bucketHardwareCores,
  classifyWorldPerfProfile,
} from '@covenant/shared';
import type {
  WorldPerfCpuPressure,
  WorldPerfReport,
  WorldPerfSnapshot,
} from '../engine-ports/world-perf.port';
import { WebTelemetryService } from '../telemetry/web-telemetry.service';
import { QualityStore } from './quality.store';

const SAMPLE_INTERVAL_MS = 250;
const LONG_TASK_WINDOW_MS = 60_000;
const MIN_RUM_FRAMES = 10;
const MIN_RUM_DURATION_SEC = 3;

export interface WorldPerfSamplerHandle {
  readonly read: () => WorldPerfSnapshot;
  readonly reset: () => void;
}

export interface WorldPerfDebugBridge {
  readonly getReport: () => WorldPerfReport | null;
  readonly reset: () => void;
  readonly open: () => void;
  readonly close: () => void;
}

interface GlobalWithPerfBridge {
  __covenantWorldPerf?: WorldPerfDebugBridge;
  readonly PressureObserver?: new (
    cb: (records: readonly { readonly state: string }[]) => void,
  ) => {
    observe: (source: 'cpu', options?: { sampleInterval?: number }) => Promise<void>;
    disconnect: () => void;
  };
}

function parseCpuPressure(raw: string | undefined): WorldPerfCpuPressure {
  if (raw === 'nominal' || raw === 'fair' || raw === 'serious' || raw === 'critical') {
    return raw;
  }
  return 'unavailable';
}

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

  private readonly visibleSignal = signal(false);
  private readonly attachedSignal = signal(false);
  private readonly snapshotSignal = signal<WorldPerfSnapshot | null>(null);
  private readonly longTasksLastMinSignal = signal(0);
  private readonly cpuPressureSignal = signal<WorldPerfCpuPressure>('unavailable');

  readonly visible = this.visibleSignal.asReadonly();
  readonly attached = this.attachedSignal.asReadonly();
  readonly snapshot = this.snapshotSignal.asReadonly();
  readonly longTasksLastMin = this.longTasksLastMinSignal.asReadonly();
  readonly cpuPressure = this.cpuPressureSignal.asReadonly();
  readonly profileId = computed<WorldPerfProfileId>(() => {
    const hw = this.quality.profile();
    return classifyWorldPerfProfile({
      cores: hw.hardwareConcurrency,
      memoryGb: hw.deviceMemoryGb,
      coarsePointer: hw.coarsePointer,
    });
  });

  open(): void {
    this.visibleSignal.set(true);
    this.refreshNow();
  }

  close(): void {
    this.visibleSignal.set(false);
  }

  toggle(): void {
    if (this.visibleSignal()) {
      this.close();
      return;
    }
    this.open();
  }

  attachWorld(sampler: WorldPerfSamplerHandle): void {
    this.detachWorld();
    this.sampler = sampler;
    this.sessionLongTasks = 0;
    this.attachedSignal.set(true);
    if (!this.isBrowser) return;

    this.startObservers();
    this.refreshNow();
    this.pollHandle = setInterval(() => {
      if (this.visibleSignal()) this.refreshNow();
    }, SAMPLE_INTERVAL_MS);
    (globalThis as unknown as GlobalWithPerfBridge).__covenantWorldPerf = {
      getReport: () => this.buildReport(),
      reset: () => this.resetSession(),
      open: () => this.open(),
      close: () => this.close(),
    };
  }

  resetSession(): void {
    this.sessionLongTasks = 0;
    this.longTaskTimestampsMs.length = 0;
    this.longTasksLastMinSignal.set(0);
    this.sampler?.reset();
    this.refreshNow();
  }

  detachWorld(): void {
    const active = this.sampler;
    if (active) this.flushSessionSummary(active);
    this.sampler = null;
    this.attachedSignal.set(false);
    this.snapshotSignal.set(null);
    this.stopObservers();
    if (this.pollHandle !== null) {
      clearInterval(this.pollHandle);
      this.pollHandle = null;
    }
    if (this.isBrowser) {
      delete (globalThis as unknown as GlobalWithPerfBridge).__covenantWorldPerf;
    }
  }

  buildReport(): WorldPerfReport | null {
    const snapshot = this.sampler?.read() ?? this.snapshotSignal();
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
      cpuPressure: this.cpuPressureSignal(),
      snapshot,
    };
  }

  ngOnDestroy(): void {
    this.detachWorld();
  }

  private refreshNow(): void {
    if (!this.sampler) return;
    this.pruneLongTasks(performance.now());
    this.snapshotSignal.set(this.sampler.read());
  }

  private flushSessionSummary(sampler: WorldPerfSamplerHandle): void {
    const snap = sampler.read();
    if (
      snap.frames.totalFrames < MIN_RUM_FRAMES ||
      snap.frames.elapsedSec < MIN_RUM_DURATION_SEC
    ) {
      return;
    }
    const hw = this.quality.profile();
    void this.telemetry.recordWorldPerfSession({
      profile: this.profileId(),
      coresBucket: bucketHardwareCores(hw.hardwareConcurrency),
      memoryBucketGb: bucketDeviceMemoryGb(hw.deviceMemoryGb),
      durationSec: snap.frames.elapsedSec,
      fpsAvg: snap.frames.fpsAvg,
      frameTimeP95Ms: snap.frames.frameP95Ms,
      frameTimeP99Ms: snap.frames.frameP99Ms,
      framesOver33Ms: snap.frames.framesOver33Ms,
      framesOver50Ms: snap.frames.framesOver50Ms,
      longTasksCount: this.sessionLongTasks,
    });
  }

  private startObservers(): void {
    if (typeof PerformanceObserver === 'function') {
      try {
        const observer = new PerformanceObserver((list) => {
          const now = performance.now();
          for (const entry of list.getEntries()) {
            if (entry.duration > 50) {
              this.longTaskTimestampsMs.push(now);
              this.sessionLongTasks += 1;
            }
          }
          this.pruneLongTasks(now);
        });
        observer.observe({ type: 'longtask', buffered: false });
        this.longTaskObserver = observer;
      } catch {
        this.longTaskObserver = null;
      }
    }
    const PressureCtor = (globalThis as unknown as GlobalWithPerfBridge).PressureObserver;
    if (typeof PressureCtor === 'function') {
      try {
        const observer = new PressureCtor((records) => {
          const latest = records.at(-1);
          this.cpuPressureSignal.set(parseCpuPressure(latest?.state));
        });
        void observer.observe('cpu', { sampleInterval: 2_000 }).catch(() => {
          this.cpuPressureSignal.set('unavailable');
        });
        this.pressureObserver = observer;
      } catch {
        this.cpuPressureSignal.set('unavailable');
      }
    }
  }

  private stopObservers(): void {
    this.longTaskObserver?.disconnect();
    this.longTaskObserver = null;
    this.pressureObserver?.disconnect();
    this.pressureObserver = null;
  }

  private pruneLongTasks(nowMs: number): void {
    const cutoff = nowMs - LONG_TASK_WINDOW_MS;
    while (
      this.longTaskTimestampsMs.length > 0 &&
      (this.longTaskTimestampsMs[0] ?? nowMs) < cutoff
    ) {
      this.longTaskTimestampsMs.shift();
    }
    this.longTasksLastMinSignal.set(this.longTaskTimestampsMs.length);
  }
}
