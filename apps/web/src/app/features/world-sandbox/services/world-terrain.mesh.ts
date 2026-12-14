import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';

export const WORLD_STATIC_BODY = { mass: 0, friction: 0.8, restitution: 0 } as const;

export const WATER_MIN_SIZE_M = 420;
const WATER_STYLE = { SPECULAR_POWER: 48, ALPHA: 0.82 } as const;

const TERRAIN_COLORS = {
  WATER: 0x2fa9b8,
  WATER_GLINT: 0x9ad7ff,
} as const;

export interface FollowingWater {
  readonly follow: (x: number, z: number) => void;
  readonly dispose: () => void;
}

export function createFollowingWater(
  scene: Scene,
  layout: WorldMapLayout,
  sizeM: number = WATER_MIN_SIZE_M,
): FollowingWater {
  const size = Math.max(WATER_MIN_SIZE_M, sizeM);
  const water = CreateGround('world-water', { width: size, height: size, subdivisions: 1 }, scene);
  water.position.y = layout.waterLevelM;
  const material = new StandardMaterial('world-water-mat', scene);
  material.diffuseColor = color3FromHexInt(TERRAIN_COLORS.WATER);
  material.specularColor = color3FromHexInt(TERRAIN_COLORS.WATER_GLINT);
  material.specularPower = WATER_STYLE.SPECULAR_POWER;
  material.alpha = WATER_STYLE.ALPHA;
  water.material = material;
  water.isPickable = false;
  return {
    follow: (x, z) => {
      water.position.x = x;
      water.position.z = z;
    },
    dispose: () => {
      water.dispose(false, true);
      material.dispose();
    },
  };
}
