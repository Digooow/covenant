import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { HardwareTier } from '@covenant/shared';

export interface WorldShadows {
  readonly cast: (mesh: AbstractMesh) => void;
  readonly castTree: (root: TransformNode) => void;
  readonly follow: (x: number, y: number, z: number) => void;
  readonly dispose: () => void;
}

export const WORLD_SHADOW_RULES = {
  MAP_SIZE: { ultra: 2048, balanced: 1024 },
  HALF_EXTENT_M: 36,
  LIGHT_DISTANCE_M: 60,
  DEPTH_RANGE_M: 140,
  DARKNESS: 0.35,
  BIAS: 0.004,
  NORMAL_BIAS: 0.02,
} as const;

const NO_SHADOWS: WorldShadows = {
  cast: () => undefined,
  castTree: () => undefined,
  follow: () => undefined,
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

export function createWorldShadows(sun: DirectionalLight, tier: HardwareTier): WorldShadows {
  if (tier === 'lite') return NO_SHADOWS;
  frameSun(sun);
  const generator = new ShadowGenerator(WORLD_SHADOW_RULES.MAP_SIZE[tier], sun);
  generator.usePercentageCloserFiltering = true;
  generator.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  generator.setDarkness(WORLD_SHADOW_RULES.DARKNESS);
  generator.bias = WORLD_SHADOW_RULES.BIAS;
  generator.normalBias = WORLD_SHADOW_RULES.NORMAL_BIAS;
  return {
    cast: (mesh) => generator.addShadowCaster(mesh, false),
    castTree: (root) => {
      for (const mesh of root.getChildMeshes(false).filter((mesh) => isOpaque(mesh))) {
        generator.addShadowCaster(mesh, false);
      }
    },
    follow: (x, y, z) => {
      const back = sun.direction.scale(WORLD_SHADOW_RULES.LIGHT_DISTANCE_M);
      sun.position.set(x - back.x, y - back.y, z - back.z);
    },
    dispose: () => generator.dispose(),
  };
}
