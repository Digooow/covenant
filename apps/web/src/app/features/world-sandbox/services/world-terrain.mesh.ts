import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';

export const WORLD_STATIC_BODY = { mass: 0, friction: 0.8, restitution: 0 } as const;

const WATER_SIZE_M = 420;
const WATER_STYLE = { SPECULAR_POWER: 48, ALPHA: 0.82 } as const;

const TERRAIN_COLORS = {
  WATER: 0x2f8fd0,
  WATER_GLINT: 0x9ad7ff,
  MATTE: 0x111111,
} as const;

export interface FollowingWater {
  readonly follow: (x: number, z: number) => void;
}

export function createChunkMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial('world-hex-mat', scene);
  material.diffuseColor = Color3.White();
  material.specularColor = color3FromHexInt(TERRAIN_COLORS.MATTE);
  return material;
}

export function createFollowingWater(scene: Scene, layout: WorldMapLayout): FollowingWater {
  const water = CreateGround(
    'world-water',
    { width: WATER_SIZE_M, height: WATER_SIZE_M, subdivisions: 1 },
    scene,
  );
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
  };
}
