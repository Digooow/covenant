import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import {
  PhysicsShapeContainer,
  PhysicsShapeCylinder,
  PhysicsShapeHeightField,
} from '@babylonjs/core/Physics/v2/physicsShape';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import {
  type SceneryFootprint,
  type SolidCollider,
  rockCollider,
  trunkCollider,
} from './world-scenery-footprint.model';
import { type FootprintLookup, SOLID_SCENERY_SHAPES } from './world-scenery-footprint.view';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';
import type { ChunkHeightField } from './world-terrain-surface.model';

/** Corpo estático do terreno, da praça e dos colisores do cenário (Havok). */
export const WORLD_STATIC_BODY = { mass: 0, friction: 0.8, restitution: 0 } as const;

export function createHeightFieldCollider(scene: Scene, hf: ChunkHeightField): IDisposable[] {
  if (!scene.getPhysicsEngine()) return [];
  const shape = new PhysicsShapeHeightField(
    hf.sizeX,
    hf.sizeZ,
    hf.samples,
    hf.samples,
    hf.heights,
    scene,
  );
  shape.material = {
    friction: WORLD_STATIC_BODY.friction,
    restitution: WORLD_STATIC_BODY.restitution,
  };
  const anchor = new TransformNode(`world-hf-${hf.originX}:${hf.originZ}`, scene);
  anchor.position.set(hf.originX + hf.sizeX / 2, 0, hf.originZ + hf.sizeZ / 2);
  const body = new PhysicsBody(anchor, PhysicsMotionType.STATIC, false, scene);
  body.shape = shape;
  return [body, shape, anchor];
}

const footprintOf = (radiusM: number, heightM: number): SceneryFootprint => ({
  offsetX: 0,
  offsetZ: 0,
  radiusM,
  heightM,
});

/** Sem o kit da natureza (modelos simples do começo), o tamanho dos primitivos. */
const FALLBACK_FOOTPRINTS: Readonly<Partial<Record<SceneryKind, SceneryFootprint>>> = {
  tree: footprintOf(0.28, 2.2),
  pine: footprintOf(0.32, 2.2),
  deadTree: footprintOf(0.3, 2.2),
  rock: footprintOf(0.42, 0.8),
  boulder: footprintOf(0.45, 0.85),
};

const NO_FOOTPRINTS: FootprintLookup = () => undefined;

/** Raio arredondado a 2 cm e altura a 10 cm: dezenas de formas por cena, não milhares. */
const SHAPE_STEP = { RADIUS_M: 0.02, HEIGHT_M: 0.1 } as const;

const SHAPES_BY_SCENE = new WeakMap<Scene, Map<string, PhysicsShapeCylinder>>();

function shapeCacheOf(scene: Scene): Map<string, PhysicsShapeCylinder> {
  const existing = SHAPES_BY_SCENE.get(scene);
  if (existing) return existing;
  const cache = new Map<string, PhysicsShapeCylinder>();
  SHAPES_BY_SCENE.set(scene, cache);
  scene.onDisposeObservable.addOnce(() => {
    for (const shape of cache.values()) shape.dispose();
    cache.clear();
    SHAPES_BY_SCENE.delete(scene);
  });
  return cache;
}

function sharedCylinder(scene: Scene, radiusM: number, heightM: number): PhysicsShapeCylinder {
  const r = Math.max(1, Math.round(radiusM / SHAPE_STEP.RADIUS_M));
  const h = Math.max(1, Math.round(heightM / SHAPE_STEP.HEIGHT_M));
  const key = `${r}:${h}`;
  const cache = shapeCacheOf(scene);
  const cached = cache.get(key);
  if (cached) return cached;
  const created = new PhysicsShapeCylinder(
    Vector3.Zero(),
    new Vector3(0, h * SHAPE_STEP.HEIGHT_M, 0),
    r * SHAPE_STEP.RADIUS_M,
    scene,
  );
  cache.set(key, created);
  return created;
}

export function solidPlacements(placements: readonly SceneryPlacement[]): SceneryPlacement[] {
  return placements.filter((placement) => SOLID_SCENERY_SHAPES[placement.kind] !== undefined);
}

/** Cilindro de cada sólido: tronco pela pegada do modelo, pedra baixa sem corpo. */
export function sceneryCollidersOf(
  placements: readonly SceneryPlacement[],
  lookup: FootprintLookup = NO_FOOTPRINTS,
): SolidCollider[] {
  const colliders: SolidCollider[] = [];
  for (const placement of placements) {
    const shape = SOLID_SCENERY_SHAPES[placement.kind];
    const footprint = lookup(placement) ?? FALLBACK_FOOTPRINTS[placement.kind];
    if (!shape || !footprint) continue;
    const collider =
      shape === 'trunk' ? trunkCollider(placement, footprint) : rockCollider(placement, footprint);
    if (collider) colliders.push(collider);
  }
  return colliders;
}

export function buildSceneryColliders(
  scene: Scene,
  placements: readonly SceneryPlacement[],
  name: string,
  lookup: FootprintLookup = NO_FOOTPRINTS,
): IDisposable[] {
  if (!scene.getPhysicsEngine()) return [];
  const colliders = sceneryCollidersOf(placements, lookup);
  if (colliders.length === 0) return [];
  const container = new PhysicsShapeContainer(scene);
  const pos = new Vector3();
  for (const collider of colliders) {
    pos.set(collider.x, collider.y, collider.z);
    container.addChild(sharedCylinder(scene, collider.radiusM, collider.heightM), pos);
  }
  container.material = {
    friction: WORLD_STATIC_BODY.friction,
    restitution: WORLD_STATIC_BODY.restitution,
  };
  const anchor = new TransformNode(name, scene);
  const body = new PhysicsBody(anchor, PhysicsMotionType.STATIC, false, scene);
  body.shape = container;
  return [body, container, anchor];
}
