import type { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { createWorldPerfProbe } from './world-perf-probe';

describe('world-perf-probe', () => {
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
});
