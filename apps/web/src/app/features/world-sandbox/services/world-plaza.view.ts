import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import type { WorldVector3 } from '@covenant/shared';
import { type ShadowCaster, flatMaterial } from './world-scenery.view';
import { WORLD_STATIC_BODY } from './world-terrain.mesh';

type BlockSpec = readonly [
  name: string,
  size: readonly [number, number, number],
  offset: readonly [number, number, number],
  color: number,
  rotationX: number,
];

const BLOCKS: readonly BlockSpec[] = [
  ['step-1', [2, 0.15, 1], [4, 0.075, 3], 0x9a8c74, 0],
  ['step-2', [2, 0.3, 1], [4, 0.15, 4], 0x8a7a62, 0],
  ['step-3', [2, 0.45, 1], [4, 0.225, 5], 0x7a6a54, 0],
  ['ramp', [2.4, 0.2, 5], [-4, 0.75, 4], 0x7b5a3c, -0.32],
  ['wall', [6, 1.4, 0.4], [0, 0.7, -6], 0x857868, 0],
  ['crate-a', [0.8, 0.8, 0.8], [2.5, 0.4, -2], 0x8b6440, 0],
  ['crate-b', [0.8, 0.8, 0.8], [-2.5, 0.4, -2.5], 0x6b4e34, 0],
  ['plateau', [4, 0.6, 4], [-7, 0.3, -3], 0x918470, 0],
];

const PLAZA_DISC = { LIFT_M: 0.015, THICKNESS_M: 0.02, TESSELLATION: 40 } as const;
const PLAZA_RINGS: readonly (readonly [name: string, radius: number, color: number])[] = [
  ['outer', 3.4, 0x9c8a66],
  ['inner', 2.1, 0xb5a17a],
];

function createPlazaDiscs(scene: Scene, origin: WorldVector3): IDisposable[] {
  return PLAZA_RINGS.map(([name, radius, color], index) => {
    const disc = CreateCylinder(
      `world-plaza-${name}`,
      {
        height: PLAZA_DISC.THICKNESS_M,
        diameter: radius * 2,
        tessellation: PLAZA_DISC.TESSELLATION,
      },
      scene,
    );
    disc.position.set(origin.x, origin.y + PLAZA_DISC.LIFT_M * (index + 1), origin.z);
    disc.material = flatMaterial(scene, `world-plaza-${name}-mat`, color);
    disc.isPickable = false;
    disc.receiveShadows = true;
    return { dispose: () => disc.dispose(false, true) };
  });
}

function createTrainingBlocks(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
): IDisposable[] {
  return BLOCKS.flatMap(([name, size, offset, color, rotationX]) => {
    const [width, height, depth] = size;
    const mesh = CreateBox(`world-${name}`, { width, height, depth }, scene);
    mesh.position.set(origin.x + offset[0], origin.y + offset[1], origin.z + offset[2]);
    mesh.rotation.x = rotationX;
    mesh.material = flatMaterial(scene, `world-${name}-mat`, color);
    const body = new PhysicsAggregate(mesh, PhysicsShapeType.BOX, WORLD_STATIC_BODY, scene);
    cast(mesh);
    mesh.receiveShadows = true;
    return [body, { dispose: () => mesh.dispose(false, true) }];
  });
}

export function buildSpawnPlaza(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
): IDisposable[] {
  return [...createPlazaDiscs(scene, origin), ...createTrainingBlocks(scene, origin, cast)];
}
