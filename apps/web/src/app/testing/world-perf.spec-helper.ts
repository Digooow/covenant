import type { WorldPerfSnapshot } from '../core/engine-ports/world-perf.port';

/** Snapshot realista do HUD de desempenho, usado pelos specs do mundo 3D. */
export function createWorldPerfSnapshotFixture(
  overrides?: Partial<WorldPerfSnapshot>,
): WorldPerfSnapshot {
  return {
    frames: {
      fpsCurrent: 60,
      fpsAvg: 58.4,
      frameAvgMs: 17.1,
      frameP95Ms: 22.5,
      frameP99Ms: 31.2,
      frameWorst5sMs: 34.0,
      framesOver33Ms: 2,
      framesOver50Ms: 0,
      totalFrames: 180,
      elapsedSec: 5.5,
    },
    cpu: {
      totalMs: 18.4,
      physicsMs: 1.4,
      logicMs: 2.1,
      worldBuildMs: 9.8,
      gpuSubmitMs: 4.2,
      chunkLastMs: 12.1,
      chunkMaxMs: 41.3,
      farTileLastMs: 6.5,
      colliderLastMs: 2.8,
    },
    workers: [],
    gpu: {
      frameMs: 7.4,
      drawCalls: 142,
      activeMeshes: 89,
      triangles: 48200,
      textures: 19,
      renderer: 'ANGLE (NVIDIA GeForce RTX 4080)',
      backend: 'WebGL2',
    },
    memory: {
      jsHeapUsedMb: 128.4,
      jsHeapLimitMb: 2048,
      estTexturesMb: 54.2,
      estGeometryMb: 12.6,
      sceneObjects: 312,
    },
    world: {
      loadedChunks: 25,
      farTiles: 16,
      sceneryObjects: 420,
      chunkBuildsTotal: 25,
    },
    network: {
      remotePlayers: 3,
      messagesPerSec: 15,
      latencyMs: 42,
    },
    bottleneck: 'CPU',
    ...overrides,
  };
}
