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

export const SCENERY_COLLIDER_SIZES: Partial<Record<SceneryKind, ColliderSize>> = {
  tree: [0.28, 2.2],
  pine: [0.32, 2.2],
  deadTree: [0.3, 2.2],
  rock: [0.42, 0.8],
  boulder: [0.45, 0.85],
};

export function solidPlacements(placements: readonly SceneryPlacement[]): SceneryPlacement[] {
  return placements.filter((placement) => SCENERY_COLLIDER_SIZES[placement.kind] !== undefined);
}

export function buildSceneryColliders(
  scene: Scene,
  placements: readonly SceneryPlacement[],
  name: string,
): IDisposable[] {
  const solids = solidPlacements(placements);
  if (solids.length === 0) return [];
  const container = new PhysicsShapeContainer(scene);
  const shapes = solids.map((placement) => {
    const [radiusM, heightM] = SCENERY_COLLIDER_SIZES[placement.kind] ?? [0, 0];
    const shape = new PhysicsShapeCylinder(
      Vector3.Zero(),
      new Vector3(0, heightM * placement.scale, 0),
      radiusM * placement.scale,
      scene,
    );
    container.addChild(shape, new Vector3(placement.x, placement.y, placement.z));
    return shape;
  });
  container.material = {
    friction: WORLD_STATIC_BODY.friction,
    restitution: WORLD_STATIC_BODY.restitution,
  };
  const anchor = new TransformNode(name, scene);
  const body = new PhysicsBody(anchor, PhysicsMotionType.STATIC, false, scene);
  body.shape = container;
  return [body, container, ...shapes, anchor];
}
