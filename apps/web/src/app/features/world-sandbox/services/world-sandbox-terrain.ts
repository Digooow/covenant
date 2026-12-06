import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';

export function spawnVectorFor(layout: WorldMapLayout): Vector3 {
  const spawn = worldSpawnPosition(layout);
  return new Vector3(spawn.x, spawn.y, spawn.z);
}

export const WORLD_LIGHTING = {
  SKY_FILL: 0xe6ecf2,
  COOL_BOUNCE: 0x9aa3b8,
  FILL_INTENSITY: 0.8,
  WARM_KEY: 0xffe5b4,
  KEY_INTENSITY: 0.8,
  KEY_DIRECTION: [0.55, -1, 0.45],
} as const;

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
