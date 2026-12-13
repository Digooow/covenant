import { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorldPerfProbe } from './world-perf-probe';

function createProbeWithMockedTimer(timerQuery: unknown) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  vi.spyOn(engine, 'getRenderingCanvas').mockReturnValue({} as HTMLCanvasElement);
  const baseCaps = engine.getCaps();
  vi.spyOn(engine, 'getCaps').mockReturnValue({
    ...baseCaps,
    timerQuery: timerQuery as typeof baseCaps.timerQuery,
  });
  const engineWithTimer = engine as unknown as Engine & {
    captureGPUFrameTime: (value: boolean) => void;
    getGPUFrameTimeCounter: () => { current: number };
  };
  const captureSpy = vi.spyOn(engineWithTimer, 'captureGPUFrameTime').mockImplementation(() => {});
  const counterStub = { current: 4_250_000 };
  vi.spyOn(engineWithTimer, 'getGPUFrameTimeCounter').mockReturnValue(
    counterStub as ReturnType<Engine['getGPUFrameTimeCounter']>,
  );

  const probe = createWorldPerfProbe({
    engine: engine as unknown as Engine,
    scene,
    readGroundStats: () => undefined,
    readNetworkMetrics: () => undefined,
  });
  return { engine, scene, probe, captureSpy };
}

describe('world-perf-probe', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('samples frame, cpu slices, gpu, world and network counters and disposes cleanly', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const probe = createWorldPerfProbe({
      engine: engine as unknown as Engine,
      scene,
      readGroundStats: () => ({
        loadedChunks: 25,
        farTiles: 12,
        sceneryObjects: 420,
        chunkBuildsTotal: 25,
        lastChunkMs: 14.5,
        maxChunkMs: 42.2,
        lastColliderMs: 3.1,
        lastFarTileMs: 6.4,
      }),
      readNetworkMetrics: () => ({
        remotePlayers: 2,
        messagesPerSec: 12,
        latencyMs: 38,
      }),
    });

    probe.recordLogicMs(1.8);
    probe.recordWorldBuildMs(14.5);
    scene.onAfterRenderObservable.notifyObservers(scene);

    const snapshot = probe.snapshot();
    expect(snapshot.gpu.backend).toBe('WebGL2');
    expect(snapshot.cpu.logicMs).toBeCloseTo(1.8);
    expect(snapshot.cpu.worldBuildMs).toBeCloseTo(14.5);
    expect(snapshot.cpu.chunkMaxMs).toBeCloseTo(42.2);
    expect(snapshot.world).toEqual({
      loadedChunks: 25,
      farTiles: 12,
      sceneryObjects: 420,
      chunkBuildsTotal: 25,
    });
    expect(snapshot.network).toEqual({
      remotePlayers: 2,
      messagesPerSec: 12,
      latencyMs: 38,
    });

    probe.resetSession();
    expect(probe.snapshot().frames.totalFrames).toBe(0);

    probe.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('registers Babylon GPU timeQuery extensions, samples GPU frameMs when timerQuery exists, and disables capture on dispose', () => {
    const proto = Engine.prototype as unknown as {
      captureGPUFrameTime?: unknown;
      getGPUFrameTimeCounter?: unknown;
    };
    expect(typeof proto.captureGPUFrameTime).toBe('function');
    expect(typeof proto.getGPUFrameTimeCounter).toBe('function');

    const { engine, scene, probe, captureSpy } = createProbeWithMockedTimer({});
    expect(captureSpy).toHaveBeenCalledWith(true);
    expect(probe.snapshot().gpu.frameMs).toBe(4.25);

    probe.dispose();
    expect(captureSpy).toHaveBeenLastCalledWith(false);
    scene.dispose();
    engine.dispose();
  });

  it('skips GPU frame time capture and reports null when WebGL timerQuery extension is unavailable', () => {
    const { engine, scene, probe, captureSpy } = createProbeWithMockedTimer(undefined);
    expect(captureSpy).not.toHaveBeenCalled();
    expect(probe.snapshot().gpu.frameMs).toBeNull();

    probe.dispose();
    scene.dispose();
    engine.dispose();
  });
});
