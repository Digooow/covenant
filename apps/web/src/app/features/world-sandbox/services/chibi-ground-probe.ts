import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsRaycastResult } from '@babylonjs/core/Physics/physicsRaycastResult';
import type { PhysicsEngine } from '@babylonjs/core/Physics/v2/physicsEngine';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldVector3 } from '@covenant/shared';

/** Altura do chão logo abaixo dos pés (até `depthM`), ou `null` se não houver nada por perto. */
export type GroundProbe = (feet: WorldVector3, depthM: number) => number | null;

/** O raio nasce um fio abaixo dos pés para nunca acertar a própria cápsula do herói. */
const PROBE_START_BELOW_FEET_M = 0.002;

function asRaycastEngine(scene: Scene): PhysicsEngine | null {
  const engine = scene.getPhysicsEngine();
  if (!engine || !('raycastToRef' in engine)) return null;
  return engine as PhysicsEngine;
}

/**
 * Raio físico para baixo (terreno, praça, pedras): o mesmo chão em que a cápsula
 * se apoia. O colisor do terreno tem os mesmos vértices da malha visível, então o
 * ponto acertado é o chão que o jogador vê.
 */
export function createPhysicsGroundProbe(scene: Scene): GroundProbe {
  const result = new PhysicsRaycastResult();
  const from = new Vector3();
  const to = new Vector3();
  return (feet, depthM) => {
    const engine = asRaycastEngine(scene);
    if (!engine) return null;
    from.set(feet.x, feet.y - PROBE_START_BELOW_FEET_M, feet.z);
    to.set(feet.x, feet.y - depthM, feet.z);
    engine.raycastToRef(from, to, result);
    return result.hasHit ? result.hitPointWorld.y : null;
  };
}
