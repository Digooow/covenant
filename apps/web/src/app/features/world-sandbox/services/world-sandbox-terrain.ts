import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { toNum3 } from './world-data-tuple.util';
import skyData from './world-sky.data.json';

export function spawnVectorFor(layout: WorldMapLayout): Vector3 {
  const spawn = worldSpawnPosition(layout);
  return new Vector3(spawn.x, spawn.y, spawn.z);
}

export const WORLD_LIGHTING: {
  readonly SKY_FILL: number;
  readonly COOL_BOUNCE: number;
  readonly FILL_INTENSITY: number;
  readonly WARM_KEY: number;
  readonly KEY_INTENSITY: number;
  readonly KEY_DIRECTION: readonly [number, number, number];
} = {
  ...skyData.lighting,
  KEY_DIRECTION: toNum3(skyData.lighting.KEY_DIRECTION),
};

export function addWorldSandboxLights(scene: Scene): DirectionalLight {
  const hemi = new HemisphericLight('world-hemi', new Vector3(0, 1, 0), scene);
  hemi.diffuse = color3FromHexInt(WORLD_LIGHTING.SKY_FILL);
  hemi.groundColor = color3FromHexInt(WORLD_LIGHTING.COOL_BOUNCE);
  hemi.intensity = WORLD_LIGHTING.FILL_INTENSITY;
  const [x, y, z] = WORLD_LIGHTING.KEY_DIRECTION;
  const sun = new DirectionalLight('world-sun', new Vector3(x, y, z).normalize(), scene);
  sun.diffuse = color3FromHexInt(WORLD_LIGHTING.WARM_KEY);
  sun.intensity = WORLD_LIGHTING.KEY_INTENSITY;
  return sun;
}
