import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';

export const WORLD_SANDBOX_SPAWN = new Vector3(0, 0, 0);
const GROUND_SIZE_M = 64;

interface BlockSpec {
  readonly name: string;
  readonly size: readonly [number, number, number];
  readonly position: readonly [number, number, number];
  readonly rotationX?: number;
  readonly color: number;
}

/** Blocos de teste do controlador: degraus (step-up), rampa (inclinação), muro e caixotes. */
const BLOCKS: readonly BlockSpec[] = [
  { name: 'step-1', size: [2, 0.15, 1], position: [4, 0.075, 3], color: 0xfbbf24 },
  { name: 'step-2', size: [2, 0.3, 1], position: [4, 0.15, 4], color: 0xf59e0b },
  { name: 'step-3', size: [2, 0.45, 1], position: [4, 0.225, 5], color: 0xd97706 },
  { name: 'ramp', size: [2.4, 0.2, 5], position: [-4, 0.75, 4], rotationX: -0.32, color: 0x38bdf8 },
  { name: 'wall', size: [6, 1.4, 0.4], position: [0, 0.7, -6], color: 0xa78bfa },
  { name: 'crate-a', size: [0.8, 0.8, 0.8], position: [2.5, 0.4, -2], color: 0xfb7185 },
  { name: 'crate-b', size: [0.8, 0.8, 0.8], position: [-2.5, 0.4, -2.5], color: 0x34d399 },
  { name: 'plateau', size: [4, 0.6, 4], position: [-7, 0.3, -3], color: 0x60a5fa },
];

function solidMaterial(scene: Scene, name: string, hex: number): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color3FromHexInt(hex);
  mat.specularColor = color3FromHexInt(0x111111);
  return mat;
}

function addStaticCollider(mesh: Mesh, shape: PhysicsShapeType, scene: Scene): PhysicsAggregate {
  return new PhysicsAggregate(mesh, shape, { mass: 0, friction: 0.8, restitution: 0 }, scene);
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

/** Ilha de testes estática com colisores Havok (massa 0). */
export function buildWorldSandboxTerrain(scene: Scene): readonly PhysicsAggregate[] {
  const ground = CreateGround(
    'world-ground',
    { width: GROUND_SIZE_M, height: GROUND_SIZE_M, subdivisions: 2 },
    scene,
  );
  ground.material = solidMaterial(scene, 'world-ground-mat', 0x4d9a2a);
  const colliders = [addStaticCollider(ground, PhysicsShapeType.BOX, scene)];

  for (const block of BLOCKS) {
    const [width, height, depth] = block.size;
    const mesh = CreateBox(`world-${block.name}`, { width, height, depth }, scene);
    mesh.position.set(...block.position);
    mesh.rotation.x = block.rotationX ?? 0;
    mesh.material = solidMaterial(scene, `world-${block.name}-mat`, block.color);
    colliders.push(addStaticCollider(mesh, PhysicsShapeType.BOX, scene));
  }
  return colliders;
}
