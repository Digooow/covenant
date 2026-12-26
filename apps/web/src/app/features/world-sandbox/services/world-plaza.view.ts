import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import type { WorldVector3 } from '@covenant/shared';
import plazaData from './world-plaza.data.json';
import { type ShadowCaster, type ShadowRemover, flatMaterial } from './world-scenery.view';
import { WORLD_STATIC_BODY } from './world-terrain.mesh';

type BlockSpec = readonly [
  name: string,
  size: readonly [number, number, number],
  offset: readonly [number, number, number],
  color: number,
  rotationX: number,
];

const BLOCKS = plazaData.blocks as unknown as readonly BlockSpec[];
const PLAZA_DISC = plazaData.disc;
const PLAZA_RINGS = plazaData.rings as unknown as readonly (readonly [
  name: string,
  radius: number,
  color: number,
])[];

function createPlazaDiscs(scene: Scene, origin: WorldVector3): IDisposable[] {
  return PLAZA_RINGS.map(([name, radius, color], index) => {
    const disc = CreateCylinder(
      `world-plaza-${name}`,
      {
        height: PLAZA_DISC.thicknessM,
        diameter: radius * 2,
        tessellation: PLAZA_DISC.tessellation,
      },
      scene,
    );
    disc.position.set(origin.x, origin.y + PLAZA_DISC.liftM * (index + 1), origin.z);
    disc.material = flatMaterial(scene, `world-plaza-${name}-mat`, color);
    disc.isPickable = false;
    disc.receiveShadows = true;
    disc.freezeWorldMatrix();
    disc.doNotSyncBoundingInfo = true;
    disc.geometry?.clearCachedData();
    return { dispose: () => disc.dispose(false, true) };
  });
}

function createTrainingBlocks(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
  removeShadow?: ShadowRemover,
): IDisposable[] {
  return BLOCKS.flatMap(([name, size, offset, color, rotationX]) => {
    const [width, height, depth] = size;
    const mesh = CreateBox(`world-${name}`, { width, height, depth }, scene);
    mesh.position.set(origin.x + offset[0], origin.y + offset[1], origin.z + offset[2]);
    mesh.rotation.x = rotationX;
    mesh.material = flatMaterial(scene, `world-${name}-mat`, color);
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
    const body = new PhysicsAggregate(mesh, PhysicsShapeType.BOX, WORLD_STATIC_BODY, scene);
    mesh.geometry?.clearCachedData();
    cast(mesh);
    mesh.receiveShadows = true;
    return [
      body,
      {
        dispose: () => {
          removeShadow?.(mesh);
          mesh.dispose(false, true);
        },
      },
    ];
  });
}

export function buildSpawnPlaza(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
  removeShadow?: ShadowRemover,
): IDisposable[] {
  return [
    ...createPlazaDiscs(scene, origin),
    ...createTrainingBlocks(scene, origin, cast, removeShadow),
  ];
}
