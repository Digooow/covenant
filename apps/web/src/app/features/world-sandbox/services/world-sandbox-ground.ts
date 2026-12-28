import { type HardwareTier, type WorldMapLayout } from '@covenant/shared';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { createWorldChunkStreamer } from './world-chunk-streamer';
import type { CpuPressureLevel } from './world-chunk-streamer.model';
import {
  WATER_SUBDIVISIONS,
  worldViewProfileFor,
  worldViewDistances,
} from './world-view-profile.model';
import { type WorldNatureDrawing, createNatureDrawing } from '../gpu-world/gpu-world.setup';
import { worldNatureRadiusChunks } from './world-atmosphere.model';
import type { WorldFrameParts } from './world-frame-step';
import { createWorldGenPool } from './world-gen.pool';
import { createGrassField } from './world-grass-field.view';
import { HORIZON_GRASS_PROFILES } from './world-ground-cover.model';
import { type NatureKit, disposeNatureKit, natureWarmTargets } from './world-nature-kit.view';
import { type WorldPhysicsClient, createWorldPhysicsClient } from './world-physics.client';
import { type FixedRegion, createFixedRegion } from './world-region-scenery';
import { withFixedRegionPool } from './world-region-pool';
import { type SceneryBatchPool, createSceneryBatchPool } from './world-scenery-batch.pool';
import { type WorldSimClient, createWorldSimClient } from './world-sim.client';
import type { WorldShadows } from './world-shadows.view';
import {
  TERRAIN_ANISOTROPY,
  TERRAIN_TEXTURE_SIZES,
  setTerrainCarpetReach,
} from './world-terrain-splat.material';
import { createFollowingWater } from './world-water.view';

export type WorldGround = WorldFrameParts['ground'];

function bindNatureKit(
  scene: Scene,
  tier: HardwareTier,
  loadKit: WorldNatureDrawing['loadKit'],
  onReady: (kit: NatureKit) => boolean,
): Promise<void> {
  return loadKit(scene, tier)
    .then((kit) => {
      if (scene.isDisposed || !onReady(kit)) disposeNatureKit(kit);
    })
    .catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldGround] Kit de natureza indisponível (${reason}).`);
    });
}

const VALID_CPU_PRESSURES = new Set<CpuPressureLevel>(['nominal', 'fair', 'serious', 'critical']);

type CpuPressureObserverCtor = new (
  cb: (records: readonly { readonly state: string }[]) => void,
) => {
  observe: (source: 'cpu', options?: { sampleInterval?: number }) => Promise<void>;
  disconnect: () => void;
};

function createCpuPressureReader(): {
  readonly read: () => CpuPressureLevel;
  readonly dispose: () => void;
} {
  let level: CpuPressureLevel = 'unavailable';
  const ctor = Object.getOwnPropertyDescriptor(globalThis, 'PressureObserver')?.value as
    CpuPressureObserverCtor | undefined;
  let observer: { disconnect: () => void } | null = null;
  if (typeof ctor === 'function') {
    try {
      const created = new ctor((records) => {
        const next = records.at(-1)?.state as CpuPressureLevel | undefined;
        level = next && VALID_CPU_PRESSURES.has(next) ? next : 'unavailable';
      });
      observer = created;
      void created.observe('cpu', { sampleInterval: 2_000 }).catch(() => {
        level = 'unavailable';
      });
    } catch {
      observer = null;
    }
  }
  return {
    read: () => level,
    dispose: () => {
      observer?.disconnect();
      observer = null;
    },
  };
}

interface GroundHandleDeps {
  readonly scene: Scene;
  readonly spawn: Vector3;
  readonly shadows: WorldShadows;
  readonly pool: ReturnType<typeof createWorldGenPool>;
  readonly batchPool: SceneryBatchPool;
  readonly simClient: WorldSimClient;
  readonly physicsClient: WorldPhysicsClient;
  readonly streamer: ReturnType<typeof createWorldChunkStreamer>;
  readonly water: ReturnType<typeof createFollowingWater>;
  readonly grass: ReturnType<typeof createGrassField>;
  readonly pressure: ReturnType<typeof createCpuPressureReader>;
  readonly natureReady: Promise<void>;
  readonly fixedRegion: FixedRegion | null;
  readonly drawing: WorldNatureDrawing;
  readonly state: { disposed: boolean; kit: NatureKit | null };
}

function collectWorkerStats(deps: GroundHandleDeps) {
  return [
    ...deps.pool.workerStats(),
    ...deps.batchPool.workerStats(),
    ...deps.simClient.workerStats(),
    ...deps.physicsClient.workerStats(),
  ];
}

function disposeGroundDeps(deps: GroundHandleDeps): void {
  deps.state.disposed = true;
  if (deps.state.kit) {
    disposeNatureKit(deps.state.kit);
    deps.state.kit = null;
  }
  deps.fixedRegion?.dispose();
  deps.water.dispose();
  deps.grass.dispose();
  deps.streamer.dispose();
  deps.drawing.dispose();
  deps.batchPool.dispose();
  deps.simClient.dispose();
  deps.physicsClient.dispose();
  deps.pool.dispose();
  deps.pressure.dispose();
  deps.shadows.dispose();
}

function buildGroundHandle(deps: GroundHandleDeps): WorldGround {
  const { scene, spawn, simClient, streamer, water, grass, natureReady, state } = deps;
  return {
    ready: async () => {
      await natureReady;
      if (state.disposed || scene.isDisposed) return;
      streamer.prime(spawn.x, spawn.z);
      grass.prime?.(spawn.x, spawn.z);
    },
    primeAt: (x, z) => {
      if (state.disposed || scene.isDisposed) return;
      streamer.prime(x, z);
      grass.prime?.(x, z);
    },
    warmTargets: () =>
      state.disposed || scene.isDisposed
        ? []
        : [...(state.kit ? natureWarmTargets(state.kit) : []), ...(grass.warmTargets?.() ?? [])],
    readiness: (x, z, view) => ({
      ...streamer.readiness(x, z, view),
      grass: grass.readiness?.(view) ?? { done: 1, total: 1 },
    }),
    isAreaLoaded: streamer.isAreaLoaded,
    follow: (x, z, skipSceneryColliders, motion) => {
      streamer.update(x, z, skipSceneryColliders, motion);
      grass.update(x, z, motion);
      water.follow(x, z);
    },
    terrainMaterial: streamer.terrainMaterial,
    syncSimulation: (x, y, z, nowMs) => simClient.setLocalFocus(x, y, z, nowMs),
    perfStats: streamer.perfStats,
    resetPerf: streamer.resetPerf,
    workerStats: () => collectWorkerStats(deps),
    cpuPressure: () => deps.pressure.read(),
    trunksNear: streamer.trunksNear,
    fixedRegion: deps.fixedRegion,
    sampleHeight: streamer.sampleHeight,
    dispose: () => disposeGroundDeps(deps),
  };
}

export function createWorldGround(
  scene: Scene,
  layout: WorldMapLayout,
  spawn: Vector3,
  shadows: WorldShadows,
  tier: HardwareTier,
  coarsePointer = false,
): WorldGround {
  const terrainTextureSize =
    tier === 'ultra' ? TERRAIN_TEXTURE_SIZES.FULL : TERRAIN_TEXTURE_SIZES.BALANCED;
  const view = worldViewProfileFor(tier);
  const fixedRegion = createFixedRegion(scene, layout);
  const drawing = createNatureDrawing(scene, shadows, fixedRegion);
  const genPool = createWorldGenPool();
  const pool = fixedRegion ? withFixedRegionPool(genPool, fixedRegion.contains) : genPool;
  const batchPool = createSceneryBatchPool();
  const simClient = createWorldSimClient(layout.mapId);
  const physicsClient = createWorldPhysicsClient();
  const pressure = createCpuPressureReader();
  const streamer = createWorldChunkStreamer(scene, layout, shadows.cast, terrainTextureSize, view, {
    terrainTextureSize,
    terrainAnisotropy: TERRAIN_ANISOTROPY[tier],
    view,
    viewRadiusChunks: worldNatureRadiusChunks(tier, coarsePointer),
    pool,
    batchPool,
    physicsClient,
    removeShadow: shadows.remove,
    fixedRegion,
    createBatcher: drawing.createBatcher,
    readCpuPressure: pressure.read,
  });
  setTerrainCarpetReach(streamer.terrainMaterial, HORIZON_GRASS_PROFILES[tier].radiusM);
  const state: { disposed: boolean; kit: NatureKit | null } = { disposed: false, kit: null };
  const natureReady = bindNatureKit(scene, tier, drawing.loadKit, (kit) => {
    if (state.disposed) return false;
    state.kit = kit;
    streamer.useNatureKit(kit);
    if (!scene.isDisposed) scene.cleanCachedTextureBuffer();
    return true;
  });
  streamer.prewarm?.(spawn.x, spawn.z);
  const waterSizeM = worldViewDistances(layout, view).reachM * 2 * 1.35;
  const water = createFollowingWater(scene, layout, waterSizeM, WATER_SUBDIVISIONS[tier]);
  const grass = createGrassField(scene, layout, tier, pool, drawing.grass);
  return buildGroundHandle({
    scene,
    spawn,
    shadows,
    pool,
    batchPool,
    simClient,
    physicsClient,
    streamer,
    water,
    grass,
    pressure,
    natureReady: Promise.all([natureReady, fixedRegion?.ready]).then(() => undefined),
    fixedRegion,
    drawing,
    state,
  });
}
