import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createWorldPerfSnapshotFixture } from '../../testing/world-perf.spec-helper';
import type { WorldPerfReport, WorldPerfSnapshot } from '../engine-ports/world-perf.port';
import { WebTelemetryService } from '../telemetry/web-telemetry.service';
import { WorldPerfStore } from './world-perf.store';

interface PerfBridge {
  readonly getReport: () => WorldPerfReport | null;
  readonly reset: () => void;
  readonly open: () => void;
  readonly close: () => void;
}

type PressureCallback = (records: readonly { readonly state: string }[]) => void;

const bridge = (): PerfBridge | undefined =>
  (globalThis as unknown as { __covenantWorldPerf?: PerfBridge }).__covenantWorldPerf;

function createSampler(snapshot: WorldPerfSnapshot = createWorldPerfSnapshotFixture()) {
  return { read: vi.fn(() => snapshot), reset: vi.fn() };
}

function stubLongTaskObserver(): { emit: (durations: readonly number[]) => void } {
  let callback: PerformanceObserverCallback | null = null;
  class FakePerformanceObserver {
    constructor(cb: PerformanceObserverCallback) {
      callback = cb;
    }
    observe(): void {
      return;
    }
    disconnect(): void {
      return;
    }
  }
  vi.stubGlobal('PerformanceObserver', FakePerformanceObserver);
  return {
    emit: (durations) => {
      const entries = durations.map((duration) => ({ duration }));
      callback?.(
        { getEntries: () => entries } as unknown as PerformanceObserverEntryList,
        {} as PerformanceObserver,
      );
    },
  };
}

function stubPressureObserver(observeResult: Promise<void> = Promise.resolve()) {
  const state = { callback: null as PressureCallback | null, disconnect: vi.fn() };
  class FakePressureObserver {
    constructor(cb: PressureCallback) {
      state.callback = cb;
    }
    observe(): Promise<void> {
      return observeResult;
    }
    disconnect(): void {
      state.disconnect();
    }
  }
  vi.stubGlobal('PressureObserver', FakePressureObserver);
  return state;
}

describe('WorldPerfStore', () => {
  afterEach(() => {
    TestBed.inject(WorldPerfStore).detachWorld();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(platform: 'browser' | 'server' = 'browser') {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: platform },
      ],
    });
    const telemetry = TestBed.inject(WebTelemetryService);
    const rum = vi.spyOn(telemetry, 'recordWorldPerfSession').mockResolvedValue(true);
    return { store: TestBed.inject(WorldPerfStore), rum };
  }

  it('abre, fecha e alterna o painel, sem leitura enquanto não há mundo', () => {
    const { store } = setup();

    store.toggle();
    expect(store.visible()).toBe(true);
    expect(store.snapshot()).toBeNull();
    store.toggle();
    expect(store.visible()).toBe(false);
    expect(store.buildReport()).toBeNull();
  });

  it('monta o relatório com a rota, a máquina e a leitura atual', () => {
    const { store } = setup();
    store.attachWorld(createSampler());

    const report = store.buildReport();

    expect(report).toMatchObject({
      profile: store.profileId(),
      longTasksLastMin: 0,
      cpuPressure: 'unavailable',
      snapshot: createWorldPerfSnapshotFixture(),
    });
    expect(report?.route).toBe(globalThis.location.pathname);
    expect(report?.machine.viewport).toMatch(/^\d+x\d+$/);
    expect(Number.isNaN(Date.parse(report?.capturedAt ?? ''))).toBe(false);
  });

  it('mede a GPU por camada sob pedido e põe a medição no relatório', async () => {
    const { store } = setup();
    const breakdown = { baselineMs: 30, layers: [{ layer: 'grama', meshes: 12, savedMs: 9 }] };
    const pending: ((value: typeof breakdown | null) => void)[] = [];
    const measureGpu = vi.fn(
      () => new Promise<typeof breakdown | null>((resolve) => pending.push(resolve)),
    );
    store.attachWorld({ ...createSampler(), measureGpu });
    expect(store.buildReport()?.gpuBreakdown).toBeUndefined();

    const running = store.measureGpu();
    expect(store.gpuMeasure()).toBe('running');
    void store.measureGpu();
    expect(measureGpu).toHaveBeenCalledTimes(1);
    for (const resolve of pending) resolve(breakdown);
    await running;

    expect(store.gpuMeasure()).toBe('idle');
    expect(store.buildReport()?.gpuBreakdown).toEqual(breakdown);
  });

  it('marca a medição de GPU como indisponível quando o navegador não tem o timer', async () => {
    const { store } = setup();
    store.attachWorld({ ...createSampler(), measureGpu: vi.fn(() => Promise.resolve(null)) });
    await store.measureGpu();
    expect(store.gpuMeasure()).toBe('unavailable');
    expect(store.gpuBreakdown()).toBeNull();
  });

  it('expõe a ponte global enquanto o mundo está ligado e a remove ao desligar', () => {
    const { store } = setup();
    const sampler = createSampler();
    store.attachWorld(sampler);

    bridge()?.open();
    expect(store.visible()).toBe(true);
    expect(bridge()?.getReport()?.snapshot).toEqual(createWorldPerfSnapshotFixture());
    bridge()?.reset();
    expect(sampler.reset).toHaveBeenCalledTimes(1);
    bridge()?.close();
    expect(store.visible()).toBe(false);

    store.detachWorld();
    expect(bridge()).toBeUndefined();
    expect(store.snapshot()).toBeNull();
  });

  it('atualiza a leitura a cada 250 ms só com o painel aberto', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { store } = setup();
    const sampler = createSampler();
    store.attachWorld(sampler);
    const readsAfterAttach = sampler.read.mock.calls.length;

    vi.advanceTimersByTime(1_000);
    expect(sampler.read).toHaveBeenCalledTimes(readsAfterAttach);

    store.open();
    const readsAfterOpen = sampler.read.mock.calls.length;
    vi.advanceTimersByTime(1_000);
    expect(sampler.read).toHaveBeenCalledTimes(readsAfterOpen + 4);

    store.detachWorld();
    const readsAfterDetach = sampler.read.mock.calls.length;
    vi.advanceTimersByTime(1_000);
    expect(sampler.read).toHaveBeenCalledTimes(readsAfterDetach);
  });

  it('liga os contadores caros do motor só com o painel aberto', () => {
    const { store } = setup();
    const sampler = { ...createSampler(), setCapturing: vi.fn() };

    store.attachWorld(sampler);
    expect(sampler.setCapturing).toHaveBeenLastCalledWith(false);

    store.open();
    expect(sampler.setCapturing).toHaveBeenLastCalledWith(true);

    store.close();
    expect(sampler.setCapturing).toHaveBeenLastCalledWith(false);

    store.open();
    store.detachWorld();
    expect(sampler.setCapturing).toHaveBeenLastCalledWith(false);
  });

  it('só mantém o intervalo de 250 ms ligado enquanto o painel está aberto', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { store } = setup();
    store.attachWorld(createSampler());
    const otherTimers = vi.getTimerCount();

    store.open();
    expect(vi.getTimerCount()).toBe(otherTimers + 1);

    store.close();
    expect(vi.getTimerCount()).toBe(otherTimers);
  });

  it('conta tarefas longas acima de 50 ms no último minuto e zera ao reiniciar', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const longTasks = stubLongTaskObserver();
    const { store, rum } = setup();
    const sampler = createSampler();
    store.attachWorld(sampler);

    longTasks.emit([80, 30, 51]);
    expect(store.longTasksLastMin()).toBe(2);

    now.mockReturnValue(62_000);
    longTasks.emit([120]);
    expect(store.longTasksLastMin()).toBe(1);

    store.resetSession();
    expect(store.longTasksLastMin()).toBe(0);
    expect(sampler.reset).toHaveBeenCalledTimes(1);

    longTasks.emit([90]);
    store.detachWorld();
    expect(rum).toHaveBeenCalledWith(expect.objectContaining({ longTasksCount: 1 }));
  });

  it('segue sem contar tarefas longas quando o navegador recusa o observador', () => {
    vi.stubGlobal(
      'PerformanceObserver',
      class {
        observe(): void {
          throw new Error('longtask não suportado');
        }
        disconnect(): void {
          return;
        }
      },
    );
    const { store } = setup();

    expect(() => store.attachWorld(createSampler())).not.toThrow();
    expect(store.longTasksLastMin()).toBe(0);
  });

  it('lê a pressão de CPU e ignora estados desconhecidos', () => {
    const pressure = stubPressureObserver();
    const { store } = setup();
    store.attachWorld(createSampler());

    pressure.callback?.([{ state: 'fair' }, { state: 'serious' }]);
    expect(store.cpuPressure()).toBe('serious');

    pressure.callback?.([{ state: 'turbo' }]);
    expect(store.cpuPressure()).toBe('unavailable');

    store.detachWorld();
    expect(pressure.disconnect).toHaveBeenCalledTimes(1);
  });

  it('marca a pressão de CPU como indisponível quando a observação falha', async () => {
    const pressure = stubPressureObserver(Promise.reject(new Error('sem permissão')));
    const { store } = setup();
    store.attachWorld(createSampler());
    pressure.callback?.([{ state: 'critical' }]);
    expect(store.cpuPressure()).toBe('critical');

    await Promise.resolve();
    await Promise.resolve();

    expect(store.cpuPressure()).toBe('unavailable');
  });

  it('marca a pressão de CPU como indisponível quando o construtor falha', () => {
    vi.stubGlobal(
      'PressureObserver',
      class {
        constructor() {
          throw new Error('bloqueado por política');
        }
      },
    );
    const { store } = setup();

    store.attachWorld(createSampler());

    expect(store.cpuPressure()).toBe('unavailable');
  });

  it.each([
    ['menos de 10 quadros', { totalFrames: 9, elapsedSec: 10 }],
    ['menos de 3 segundos', { totalFrames: 300, elapsedSec: 2.9 }],
  ])('não envia o resumo da sessão com %s', (_label, frames) => {
    const { store, rum } = setup();
    const base = createWorldPerfSnapshotFixture();
    store.attachWorld(createSampler({ ...base, frames: { ...base.frames, ...frames } }));

    store.detachWorld();

    expect(rum).not.toHaveBeenCalled();
  });

  it('envia o resumo da sessão anterior ao trocar de mundo', () => {
    const { store, rum } = setup();
    store.attachWorld(createSampler());

    store.attachWorld(createSampler());

    expect(rum).toHaveBeenCalledTimes(1);
    expect(rum).toHaveBeenCalledWith(
      expect.objectContaining({ durationSec: 5.5, fpsAvg: 58.4, profile: store.profileId() }),
    );
  });

  it('no servidor guarda o mundo sem observadores, intervalo ou ponte global', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { store } = setup('server');

    store.attachWorld(createSampler());

    expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 250);
    expect(bridge()).toBeUndefined();
    expect(store.buildReport()?.snapshot).toEqual(createWorldPerfSnapshotFixture());
  });
});
