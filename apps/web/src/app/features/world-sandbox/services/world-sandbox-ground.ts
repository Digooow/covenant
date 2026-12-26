import { type HardwareTier, type WorldMapLayout } from '@covenant/shared';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { createWorldChunkStreamer } from './world-chunk-streamer';
import {
  WATER_SUBDIVISIONS,
  worldViewProfileFor,
  worldViewDistances,
} from './world-view-profile.model';
import { worldNatureRadiusChunks } from './world-atmosphere.model';
import type { WorldFrameParts } from './world-frame-step';
import { createWorldGenPool } from './world-gen.pool';
import { createGrassField } from './world-grass-field.view';
import { HORIZON_GRASS_PROFILES } from './world-ground-cover.model';
import {
  type NatureKit,
  disposeNatureKit,
  loadNatureKit,
  natureWarmTargets,
} from './world-nature-kit.view';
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
  onReady: (kit: NatureKit) => boolean,
): Promise<void> {
  return loadNatureKit(scene, tier)
    .then((kit) => {
      if (scene.isDisposed || !onReady(kit)) disposeNatureKit(kit);
    })
    .catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldGround] Kit de natureza indisponível (${reason}).`);
    });
}

interface GroundHandleDeps {
  readonly scene: Scene;
  readonly spawn: Vector3;
  readonly shadows: WorldShadows;
  readonly pool: ReturnType<typeof createWorldGenPool>;
  readonly streamer: ReturnType<typeof createWorldChunkStreamer>;
  readonly water: ReturnType<typeof createFollowingWater>;
  readonly grass: ReturnType<typeof createGrassField>;
  readonly natureReady: Promise<void>;
  readonly state: { disposed: boolean; kit: NatureKit | null };
}

function buildGroundHandle(deps: GroundHandleDeps): WorldGround {
  const { scene, spawn, shadows, pool, streamer, water, grass, natureReady, state } = deps;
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
    warmTargets: () => {
      if (state.disposed || scene.isDisposed) return [];
      return [...(state.kit ? natureWarmTargets(state.kit) : []), ...(grass.warmTargets?.() ?? [])];
    },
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
    perfStats: streamer.perfStats,
    resetPerf: streamer.resetPerf,
    workerStats: pool.workerStats,
    trunksNear: streamer.trunksNear,
    sampleHeight: streamer.sampleHeight,
    dispose: () => {
      state.disposed = true;
      if (state.kit) {
        disposeNatureKit(state.kit);
        state.kit = null;
      }
      water.dispose();
      grass.dispose();
      streamer.dispose();
      pool.dispose();
      shadows.dispose();
    },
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
  const pool = createWorldGenPool();
  const streamer = createWorldChunkStreamer(scene, layout, shadows.cast, terrainTextureSize, view, {
    terrainTextureSize,
    terrainAnisotropy: TERRAIN_ANISOTROPY[tier],
    view,
    viewRadiusChunks: worldNatureRadiusChunks(tier, coarsePointer),
    pool,
    removeShadow: shadows.remove,
  });
  setTerrainCarpetReach(streamer.terrainMaterial, HORIZON_GRASS_PROFILES[tier].radiusM);
  const state: { disposed: boolean; kit: NatureKit | null } = { disposed: false, kit: null };
  const natureReady = bindNatureKit(scene, tier, (kit) => {
    if (state.disposed) return false;
    state.kit = kit;
    streamer.useNatureKit(kit);
    return true;
  });
  const waterSizeM = worldViewDistances(layout, view).reachM * 2 * 1.35;
  const water = createFollowingWater(scene, layout, waterSizeM, WATER_SUBDIVISIONS[tier]);
  const grass = createGrassField(scene, layout, tier, pool);
  return buildGroundHandle({
    scene,
    spawn,
    shadows,
    pool,
    streamer,
    water,
    grass,
    natureReady,
    state,
  });
}
