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

export function addWorldSandboxLights(scene: Scene): void {
  const hemi = new HemisphericLight('world-hemi', new Vector3(0, 1, 0), scene);
  hemi.diffuse = color3FromHexInt(0xf8fafc);
  hemi.groundColor = color3FromHexInt(0x3f6212);
  hemi.intensity = 0.7;
  const sun = new DirectionalLight('world-sun', new Vector3(-0.5, -1, 0.35).normalize(), scene);
  sun.diffuse = color3FromHexInt(0xfff1d6);
  sun.intensity = 0.75;
}
