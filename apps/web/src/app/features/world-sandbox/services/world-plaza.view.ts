import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import type { WorldVector3 } from '@covenant/shared';
import { readNumberArray, toNum3 } from './world-data-tuple.util';
import plazaData from './world-plaza.data.json';
import { WORLD_STATIC_BODY } from './world-scenery-colliders';
import { type ShadowCaster, type ShadowRemover, flatMaterial } from './world-scenery.view';

type BlockSpec = readonly [
  name: string,
  size: readonly [number, number, number],
  offset: readonly [number, number, number],
  color: number,
  rotationX: number,
];

function toBlockSpec(entry: readonly unknown[]): BlockSpec {
  return [
    typeof entry[0] === 'string' ? entry[0] : '',
    toNum3(readNumberArray(entry[1])),
    toNum3(readNumberArray(entry[2])),
    typeof entry[3] === 'number' ? entry[3] : 0,
    typeof entry[4] === 'number' ? entry[4] : 0,
  ];
}

function toPlazaRing(entry: readonly unknown[]): readonly [string, number, number] {
  return [
    typeof entry[0] === 'string' ? entry[0] : '',
    typeof entry[1] === 'number' ? entry[1] : 0,
    typeof entry[2] === 'number' ? entry[2] : 0,
  ];
}

const BLOCKS: readonly BlockSpec[] = plazaData.blocks.map((entry) => toBlockSpec(entry));
const PLAZA_DISC = plazaData.disc;
const PLAZA_RINGS: readonly (readonly [name: string, radius: number, color: number])[] =
  plazaData.rings.map((entry) => toPlazaRing(entry));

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
