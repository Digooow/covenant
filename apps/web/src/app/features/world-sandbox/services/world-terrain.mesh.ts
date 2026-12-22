import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { attachPlanetCurvature, curvatureDropAt } from './world-curvature.model';

export const WORLD_STATIC_BODY = { mass: 0, friction: 0.8, restitution: 0 } as const;

const WATER_MIN_SIZE_M = 420;
const WATER_DEFAULT_SUBDIVISIONS = 64;
const WATER_BOUNDS_PAD_Y_M = 5;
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
  subdivisions: number = WATER_DEFAULT_SUBDIVISIONS,
): FollowingWater {
  const size = Math.max(WATER_MIN_SIZE_M, sizeM);
  const half = size / 2;
  const maxDropM = curvatureDropAt(Math.hypot(half, half));
  const water = CreateGround('world-water', { width: size, height: size, subdivisions }, scene);
  water.position.y = layout.waterLevelM;
  const material = new StandardMaterial('world-water-mat', scene);
  material.diffuseColor = color3FromHexInt(TERRAIN_COLORS.WATER);
  material.specularColor = color3FromHexInt(TERRAIN_COLORS.WATER_GLINT);
  material.specularPower = WATER_STYLE.SPECULAR_POWER;
  material.alpha = WATER_STYLE.ALPHA;
  attachPlanetCurvature(material);
  water.material = material;
  water.isPickable = false;
  water.doNotSyncBoundingInfo = true;
  water.setBoundingInfo(
    new BoundingInfo(
      new Vector3(-half, -maxDropM - WATER_BOUNDS_PAD_Y_M, -half),
      new Vector3(half, WATER_BOUNDS_PAD_Y_M, half),
    ),
  );
  let lastX = Number.NaN;
  let lastZ = Number.NaN;
  return {
    follow: (x, z) => {
      if (x === lastX && z === lastZ) return;
      lastX = x;
      lastZ = z;
      water.position.x = x;
      water.position.z = z;
    },
    dispose: () => {
      water.dispose(false, true);
      material.dispose();
    },
  };
}
