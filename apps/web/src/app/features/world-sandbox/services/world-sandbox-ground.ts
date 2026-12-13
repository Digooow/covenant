import { type HardwareTier, type WorldMapLayout } from '@covenant/shared';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { createWorldChunkStreamer } from './world-chunk-streamer';
import { WORLD_VIEW_PROFILES, worldViewDistances } from './world-far-terrain.model';
import type { WorldFrameParts } from './world-frame-step';
import { createWorldGenPool } from './world-gen.pool';
import { createGrassField } from './world-grass-field.view';
import { HORIZON_GRASS_PROFILES } from './world-ground-cover.model';
import { type NatureKit, loadNatureKit, warmNatureKitShaders } from './world-nature-kit.view';
import type { WorldShadows } from './world-shadows.view';
import {
  TERRAIN_ANISOTROPY,
  TERRAIN_TEXTURE_SIZES,
  setTerrainCarpetReach,
} from './world-terrain-splat.material';
import { createFollowingWater } from './world-terrain.mesh';

export type WorldGround = WorldFrameParts['ground'];

function bindNatureKit(
  scene: Scene,
  tier: HardwareTier,
  onReady: (kit: NatureKit) => void,
): Promise<void> {
  return loadNatureKit(scene, tier)
    .then((kit) => {
      if (!scene.isDisposed) onReady(kit);
    })
    .catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldGround] Kit de natureza indisponível (${reason}).`);
    });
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
  const view = WORLD_VIEW_PROFILES[tier];
  const pool = createWorldGenPool();
  const streamer = createWorldChunkStreamer(scene, layout, shadows.cast, terrainTextureSize, view, {
    terrainTextureSize,
    terrainAnisotropy: TERRAIN_ANISOTROPY[tier],
    view,
    viewRadiusChunks: tier === 'lite' || coarsePointer ? 2 : 3,
    pool,
    removeShadow: shadows.remove,
  });
  setTerrainCarpetReach(streamer.terrainMaterial, HORIZON_GRASS_PROFILES[tier].radiusM);
  let loadedNatureKit: NatureKit | null = null;
  const natureReady = bindNatureKit(scene, tier, (kit) => {
    loadedNatureKit = kit;
    streamer.useNatureKit(kit);
  });
  const water = createFollowingWater(
    scene,
    layout,
    worldViewDistances(layout, view).cameraMaxZ * 2,
  );
  const grass = createGrassField(scene, layout, tier, pool);
  return {
    ready: async () => {
      await natureReady;
      if (scene.isDisposed) return;
      streamer.prime(spawn.x, spawn.z);
      grass.prime?.(spawn.x, spawn.z);
    },
    warmShaders: () => {
      if (loadedNatureKit && !scene.isDisposed) warmNatureKitShaders(scene, loadedNatureKit);
    },
    follow: (x, z) => {
      streamer.update(x, z);
      grass.update(x, z);
      water.follow(x, z);
    },
    perfStats: streamer.perfStats,
    resetPerf: streamer.resetPerf,
    workerStats: pool.workerStats,
    dispose: () => {
      grass.dispose();
      streamer.dispose();
      pool.dispose();
      shadows.dispose();
    },
  };
}
