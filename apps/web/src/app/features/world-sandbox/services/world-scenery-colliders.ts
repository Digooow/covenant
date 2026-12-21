import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import {
  PhysicsShapeContainer,
  PhysicsShapeCylinder,
} from '@babylonjs/core/Physics/v2/physicsShape';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';
import { WORLD_STATIC_BODY } from './world-terrain.mesh';

type ColliderSize = readonly [radiusM: number, heightM: number];

const SCENERY_COLLIDER_SIZES: Partial<Record<SceneryKind, ColliderSize>> = {
  tree: [0.28, 2.2],
  pine: [0.32, 2.2],
  deadTree: [0.3, 2.2],
  rock: [0.42, 0.8],
  boulder: [0.45, 0.85],
};

const UNIT_SHAPES_BY_SCENE = new WeakMap<Scene, Map<SceneryKind, PhysicsShapeCylinder>>();

function sharedUnitCylinder(scene: Scene, kind: SceneryKind): PhysicsShapeCylinder {
  let cache = UNIT_SHAPES_BY_SCENE.get(scene);
  if (!cache) {
    cache = new Map();
    UNIT_SHAPES_BY_SCENE.set(scene, cache);
    scene.onDisposeObservable.addOnce(() => {
      for (const shape of cache?.values() ?? []) shape.dispose();
      cache?.clear();
      UNIT_SHAPES_BY_SCENE.delete(scene);
    });
  }
  const existing = cache.get(kind);
  if (existing) return existing;
  const [radiusM, heightM] = SCENERY_COLLIDER_SIZES[kind] ?? [0.3, 1];
  const created = new PhysicsShapeCylinder(
    Vector3.Zero(),
    new Vector3(0, heightM, 0),
    radiusM,
    scene,
  );
  cache.set(kind, created);
  return created;
}

export function solidPlacements(placements: readonly SceneryPlacement[]): SceneryPlacement[] {
  return placements.filter((placement) => SCENERY_COLLIDER_SIZES[placement.kind] !== undefined);
}

export function buildSceneryColliders(
  scene: Scene,
  placements: readonly SceneryPlacement[],
  name: string,
): IDisposable[] {
  if (!scene.getPhysicsEngine()) return [];
  const solids = solidPlacements(placements);
  if (solids.length === 0) return [];
  const container = new PhysicsShapeContainer(scene);
  const pos = new Vector3();
  const scale = new Vector3();
  for (const placement of solids) {
    const unitShape = sharedUnitCylinder(scene, placement.kind);
    const s = placement.scale;
    pos.set(placement.x, placement.y, placement.z);
    scale.set(s, s, s);
    container.addChild(unitShape, pos, undefined, scale);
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
