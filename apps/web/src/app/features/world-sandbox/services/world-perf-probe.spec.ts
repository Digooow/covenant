import { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Observable } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorldPerfProbe } from './world-perf-probe';
import { bytesPerTexelForFormat } from './world-perf-window.model';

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
  it('reads the GPU name through the engine public info and falls back to the backend', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const info = vi.spyOn(engine, 'getInfo');
    const build = () =>
      createWorldPerfProbe({
        engine: engine as unknown as Engine,
        scene,
        readGroundStats: () => undefined,
        readNetworkMetrics: () => undefined,
      });

    info.mockReturnValue({ vendor: 'v', renderer: ' ANGLE (Intel UHD 620) ', version: '2' });
    expect(build().snapshot().gpu.renderer).toBe('ANGLE (Intel UHD 620)');

    info.mockReturnValue({ vendor: 'v', renderer: '', version: '2' });
    expect(build().snapshot().gpu.renderer).toBe('WebGL2');

    info.mockImplementation(() => {
      throw new Error('context lost');
    });
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    expect(build().snapshot().gpu.renderer).toBe('indisponível');
    scene.dispose();
    engine.dispose();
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
    expect(captureSpy).not.toHaveBeenCalled();
    expect(probe.snapshot().gpu.frameMs).toBeNull();

    probe.setCapturing(true);
    expect(captureSpy).toHaveBeenCalledWith(true);
    expect(probe.snapshot().gpu.frameMs).toBe(4.25);

    probe.dispose();
    expect(captureSpy).toHaveBeenLastCalledWith(false);
    scene.dispose();
    engine.dispose();
  });

  it('skips GPU frame time capture and reports null when WebGL timerQuery extension is unavailable', () => {
    const { engine, scene, probe, captureSpy } = createProbeWithMockedTimer(undefined);
    probe.setCapturing(true);
    expect(captureSpy).not.toHaveBeenCalled();
    expect(probe.snapshot().gpu.frameMs).toBeNull();

    probe.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('only runs the GPU timer and scene timings while capturing is on', () => {
    const { engine, scene, probe, captureSpy } = createProbeWithMockedTimer({});

    probe.setCapturing(true);
    probe.setCapturing(true);
    expect(captureSpy).toHaveBeenCalledTimes(1);

    probe.setCapturing(false);
    expect(captureSpy).toHaveBeenLastCalledWith(false);
    expect(probe.snapshot().gpu.frameMs).toBeNull();

    probe.setCapturing(true);
    expect(captureSpy).toHaveBeenLastCalledWith(true);

    probe.dispose();
    expect(captureSpy).toHaveBeenLastCalledWith(false);
    scene.dispose();
    engine.dispose();
  });

  it('deduplicates shared GPU wrapper buffers across distinct mesh geometries', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sharedWrapper = { id: 'shared-vbo' };
    const mkMesh = (id: number) => ({
      thinInstanceCount: 0,
      getTotalVertices: () => 10_000,
      getTotalIndices: () => 30_000,
      geometry: {
        uniqueId: id,
        getVertexBuffers: () => ({ position: { getWrapperBuffer: () => sharedWrapper } }),
        getIndexBuffer: () => null,
      },
    });
    const probe = createWorldPerfProbe({
      engine: engine as unknown as Engine,
      scene,
      readGroundStats: () => undefined,
      readNetworkMetrics: () => undefined,
    });
    const oneMesh = scene as unknown as { meshes: unknown[] };
    oneMesh.meshes = [mkMesh(1)];
    const single = probe.snapshot().memory.estGeometryMb;
    oneMesh.meshes = [mkMesh(1), mkMesh(2), mkMesh(3)];
    expect(probe.snapshot().memory.estGeometryMb).toBe(single);
    probe.dispose();
    oneMesh.meshes = [];
    scene.dispose();
    engine.dispose();
  });

  it('measures pure physics time without including pre-registered afterPhysics game loop work', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const mutableScene = scene as unknown as {
      onBeforePhysicsObservable: Observable<Scene>;
      onAfterPhysicsObservable: Observable<Scene>;
    };
    mutableScene.onBeforePhysicsObservable = new Observable<Scene>();
    mutableScene.onAfterPhysicsObservable = new Observable<Scene>();
    let nowMs = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    scene.onAfterPhysicsObservable.add(() => {
      // Simula o game loop (bindWorldFrameStep) rodando 25 ms depois do Havok.
      nowMs += 25;
    });
    const probe = createWorldPerfProbe({
      engine: engine as unknown as Engine,
      scene,
      readGroundStats: () => undefined,
      readNetworkMetrics: () => undefined,
    });
    probe.setCapturing(true);
    scene.onBeforePhysicsObservable.notifyObservers(scene);
    nowMs += 1.5; // Só o passo Havok
    scene.onAfterPhysicsObservable.notifyObservers(scene);
    expect(probe.snapshot().cpu.physicsMs).toBeCloseTo(1.5, 2);

    probe.resetSession();
    expect(probe.snapshot().cpu.physicsMs).toBe(0);
    probe.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('estimates VRAM bytes per texel accurately for compressed KTX2 formats', () => {
    expect(bytesPerTexelForFormat(undefined, true)).toBeCloseTo(5.32); // RGBA8 + mips
    expect(bytesPerTexelForFormat(36492, true)).toBeCloseTo(1.33); // BC7 + mips
    expect(bytesPerTexelForFormat(37808, true)).toBeCloseTo(1.33); // ASTC 4x4 + mips
    expect(bytesPerTexelForFormat(33776, true)).toBeCloseTo(0.665); // BC1 + mips
    expect(bytesPerTexelForFormat(36492, false)).toBeCloseTo(1);
    expect(bytesPerTexelForFormat(6, false)).toBeCloseTo(1); // RED single channel
  });
});
