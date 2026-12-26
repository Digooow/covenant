import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { HardwareTier } from '@covenant/shared';
import skyData from './world-sky.data.json';

export interface WorldShadows {
  readonly cast: (mesh: AbstractMesh) => void;
  readonly remove: (mesh: AbstractMesh) => void;
  readonly castTree: (root: TransformNode) => void;
  readonly follow: (x: number, y: number, z: number, altitudeAboveGroundM?: number) => void;
  /** Redesenha o mapa de sombras (o sol do céu real andou). */
  readonly refresh: () => void;
  readonly dispose: () => void;
}

export const WORLD_SHADOW_RULES = skyData.shadows;
export const SHADOW_HIGH_ALTITUDE_SKIP_M = 70;

const ACTOR_MOVE_DIRTY_M = 0.25;

const NO_SHADOWS: WorldShadows = {
  cast: () => undefined,
  remove: () => undefined,
  castTree: () => undefined,
  follow: () => undefined,
  refresh: () => undefined,
  dispose: () => undefined,
};

function isOpaque(mesh: AbstractMesh): boolean {
  return !(mesh.material?.needAlphaBlendingForMesh(mesh) ?? false);
}

function frameSun(sun: DirectionalLight): void {
  const extent = WORLD_SHADOW_RULES.HALF_EXTENT_M;
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  sun.orthoLeft = -extent;
  sun.orthoRight = extent;
  sun.orthoTop = extent;
  sun.orthoBottom = -extent;
  sun.shadowMinZ = 0;
  sun.shadowMaxZ = WORLD_SHADOW_RULES.DEPTH_RANGE_M;
}

function snapCoord(value: number): number {
  const step = WORLD_SHADOW_RULES.SNAP_STEP_M;
  return Math.round(value / step) * step;
}

interface ShadowRefreshTracker {
  readonly markDirty: (force?: boolean) => void;
  readonly follow: (x: number, y: number, z: number, altitudeAboveGroundM?: number) => void;
}

function createShadowRefreshTracker(
  sun: DirectionalLight,
  shadowMap: ReturnType<ShadowGenerator['getShadowMap']>,
  minFramesBetweenRefresh: number,
): ShadowRefreshTracker {
  let lastSnapX = Number.NaN;
  let lastSnapY = Number.NaN;
  let lastSnapZ = Number.NaN;
  let lastActorX = Number.NaN;
  let lastActorY = Number.NaN;
  let lastActorZ = Number.NaN;
  let framesSinceRefresh = minFramesBetweenRefresh;
  let dirty = true;
  let pausedByAltitude = false;
  const backScratch = new Vector3();
  const refreshIfDue = (force: boolean): void => {
    if (!shadowMap || !dirty) return;
    if (!force && framesSinceRefresh < minFramesBetweenRefresh) return;
    dirty = false;
    framesSinceRefresh = 0;
    shadowMap.resetRefreshCounter();
  };
  return {
    markDirty: (force = false) => {
      dirty = true;
      if (!pausedByAltitude) refreshIfDue(force);
    },
    follow: (x, y, z, altitudeAboveGroundM) => {
      if (
        altitudeAboveGroundM !== undefined &&
        altitudeAboveGroundM > SHADOW_HIGH_ALTITUDE_SKIP_M
      ) {
        pausedByAltitude = true;
        return;
      }
      const resumed = pausedByAltitude;
      pausedByAltitude = false;
      framesSinceRefresh += 1;
      const sx = snapCoord(x);
      const sy = Math.round(y * 2) / 2;
      const sz = snapCoord(z);
      const sunMoved = resumed || sx !== lastSnapX || sy !== lastSnapY || sz !== lastSnapZ;
      if (sunMoved) {
        lastSnapX = sx;
        lastSnapY = sy;
        lastSnapZ = sz;
        sun.direction.scaleToRef(WORLD_SHADOW_RULES.LIGHT_DISTANCE_M, backScratch);
        sun.position.set(sx - backScratch.x, sy - backScratch.y, sz - backScratch.z);
        dirty = true;
      } else if (
        Number.isNaN(lastActorX) ||
        Math.hypot(x - lastActorX, z - lastActorZ) >= ACTOR_MOVE_DIRTY_M ||
        Math.abs(y - lastActorY) >= ACTOR_MOVE_DIRTY_M
      ) {
        dirty = true;
      }
      if (dirty && (sunMoved || framesSinceRefresh >= minFramesBetweenRefresh)) {
        lastActorX = x;
        lastActorY = y;
        lastActorZ = z;
        refreshIfDue(sunMoved);
      }
    },
  };
}

export function createWorldShadows(sun: DirectionalLight, tier: HardwareTier): WorldShadows {
  if (tier === 'lite') return NO_SHADOWS;
  frameSun(sun);
  const generator = new ShadowGenerator(WORLD_SHADOW_RULES.MAP_SIZE[tier], sun);
  generator.usePercentageCloserFiltering = true;
  generator.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  generator.setDarkness(WORLD_SHADOW_RULES.DARKNESS);
  generator.bias = WORLD_SHADOW_RULES.BIAS;
  generator.normalBias = WORLD_SHADOW_RULES.NORMAL_BIAS;
  const shadowMap = generator.getShadowMap();
  if (shadowMap) shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  const tracker = createShadowRefreshTracker(sun, shadowMap, WORLD_SHADOW_RULES.REFRESH_RATE[tier]);
  return {
    cast: (mesh) => {
      generator.addShadowCaster(mesh, false);
      tracker.markDirty(true);
    },
    remove: (mesh) => {
      generator.removeShadowCaster(mesh, false);
      tracker.markDirty(true);
    },
    castTree: (root) => {
      let added = false;
      for (const mesh of root.getChildMeshes(false)) {
        if (!isOpaque(mesh)) continue;
        generator.addShadowCaster(mesh, false);
        added = true;
      }
      if (added) tracker.markDirty(true);
    },
    follow: tracker.follow,
    refresh: () => tracker.markDirty(true),
    dispose: () => generator.dispose(),
  };
}
