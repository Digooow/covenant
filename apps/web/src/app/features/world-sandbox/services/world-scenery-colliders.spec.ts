import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { createHavokTestScene } from '../../../testing/havok-physics.spec-helper';
import { CHIBI_MOVEMENT } from './chibi-locomotion.model';
import {
  buildSceneryColliders,
  sceneryCollidersOf,
  solidPlacements,
} from './world-scenery-colliders';
import type { SceneryFootprint } from './world-scenery-footprint.model';
import type { FootprintLookup } from './world-scenery-footprint.view';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';

const HERO_RADIUS_M = CHIBI_MOVEMENT.CAPSULE_RADIUS_M;
const STEP_SEC = 1 / 60;
const GRAVITY = new Vector3(0, -9.81, 0);
const DOWN = new Vector3(0, -1, 0);

type CharacterControllerModule = typeof import('@babylonjs/core/Physics/v2/characterController');

/**
 * O controlador de verdade do Havok, com a cápsula e o degrau do herói
 * (`ChibiCharacterController`). Vem por `importActual` porque outro spec troca
 * esse módulo por um dublê e os specs dividem o mesmo pacote.
 */
async function createHeroCapsule(scene: Scene, start: { x: number; z: number }) {
  const { PhysicsCharacterController } = await vi.importActual<CharacterControllerModule>(
    '@babylonjs/core/Physics/v2/characterController',
  );
  const hero = new PhysicsCharacterController(
    new Vector3(start.x, CHIBI_MOVEMENT.HEIGHT_M / 2 + 0.05, start.z),
    { capsuleHeight: CHIBI_MOVEMENT.HEIGHT_M, capsuleRadius: HERO_RADIUS_M },
    scene,
  );
  hero.acceleration = 1;
  hero.maxAcceleration = 10_000;
  hero.maxStepHeight = CHIBI_MOVEMENT.MAX_STEP_HEIGHT_M;
  return hero;
}

const placementOf = (kind: SceneryKind, x: number, z = 0, scale = 1): SceneryPlacement => ({
  kind,
  x,
  y: 0,
  z,
  scale,
  yawRad: 0,
  variant: 0,
});

const footprint = (radiusM: number, heightM: number, offsetZ = 0): SceneryFootprint => ({
  offsetX: 0,
  offsetZ,
  radiusM,
  heightM,
});

const lookupOf =
  (byKind: Partial<Record<SceneryKind, SceneryFootprint>>): FootprintLookup =>
  (placement) =>
    byKind[placement.kind];

/** Herói de verdade (cápsula do Havok) andando para o leste por `seconds`. */
async function walkEast(
  placements: readonly SceneryPlacement[],
  lookup: FootprintLookup,
  start: { x: number; z: number },
  seconds = 3,
): Promise<{ readonly x: number; readonly z: number; readonly closest: number }> {
  const { scene, dispose } = await createHavokTestScene();
  buildSceneryColliders(scene, placements, 'teste', lookup);
  const solids = sceneryCollidersOf(placements, lookup);
  const hero = await createHeroCapsule(scene, start);
  const walk = new Vector3(CHIBI_MOVEMENT.WALK_SPEED_MPS, 0, 0);
  let closest = Number.POSITIVE_INFINITY;
  for (let frame = 0; frame < seconds / STEP_SEC; frame += 1) {
    const support = hero.checkSupport(STEP_SEC, DOWN);
    hero.setVelocity(walk);
    hero.integrate(STEP_SEC, support, GRAVITY);
    const { x, z } = hero.getPosition();
    for (const solid of solids)
      closest = Math.min(closest, Math.hypot(x - solid.x, z - solid.z) - solid.radiusM);
  }
  const { x, z } = hero.getPosition();
  dispose();
  return { x, z, closest };
}

describe('Scenery colliders', () => {
  it('keeps trees, dead trees and rocks as solid obstacles', () => {
    const kinds = solidPlacements(
      (['tree', 'pine', 'deadTree', 'rock', 'boulder', 'grass', 'fern', 'bush'] as const).map(
        (kind, index) => placementOf(kind, index),
      ),
    ).map((placement) => placement.kind);
    expect(kinds).toEqual(['tree', 'pine', 'deadTree', 'rock', 'boulder']);
  });

  it('builds nothing for a chunk without solid scenery', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    expect(buildSceneryColliders(scene, [placementOf('grass', 0)], 'vazio')).toEqual([]);
    scene.dispose();
    engine.dispose();
  });

  it('usa a pegada medida do modelo e cai no primitivo sem o kit da natureza', () => {
    const tree = placementOf('tree', 4);
    const [measured] = sceneryCollidersOf([tree], lookupOf({ tree: footprint(0.9, 10, 0.8) }));
    expect(measured?.radiusM).toBeCloseTo(0.9, 5);
    expect(measured?.z).toBeCloseTo(0.8, 5);
    const [fallback] = sceneryCollidersOf([tree]);
    expect(fallback?.radiusM).toBeCloseTo(0.28, 5);
  });

  it('o tronco grosso para o herói na casca, não no meio dele', async () => {
    const walked = await walkEast(
      [placementOf('tree', 6)],
      lookupOf({ tree: footprint(0.9, 10) }),
      { x: 0, z: 0 },
    );
    expect(walked.x).toBeLessThan(6 - 0.9 - HERO_RADIUS_M + 0.05);
    expect(walked.x).toBeGreaterThan(6 - 0.9 - HERO_RADIUS_M - 0.3);
  });

  it('bloqueia o tronco que fica fora do centro do modelo (antes dava para atravessar)', async () => {
    const walked = await walkEast(
      [placementOf('tree', 6)],
      lookupOf({ tree: footprint(0.6, 9, 0.8) }),
      { x: 0, z: 0.8 },
    );
    expect(walked.x).toBeLessThan(6 - 0.6 - HERO_RADIUS_M + 0.05);
  });

  it('desliza pela lateral do tronco sem grudar nem entrar nele', async () => {
    const walked = await walkEast(
      [placementOf('tree', 6)],
      lookupOf({ tree: footprint(0.5, 9) }),
      { x: 0, z: 0.45 },
      4,
    );
    expect(walked.x).toBeGreaterThan(7.5);
    expect(walked.closest).toBeGreaterThan(HERO_RADIUS_M - 0.05);
  });

  it('não trava em pedra pequena e para na pedra grande', async () => {
    const rock = footprint(0.5, 1);
    const small = await walkEast([placementOf('rock', 4, 0, 0.3)], lookupOf({ rock }), {
      x: 0,
      z: 0,
    });
    expect(small.x).toBeGreaterThan(6);
    const big = await walkEast([placementOf('boulder', 4, 0, 2)], lookupOf({ boulder: rock }), {
      x: 0,
      z: 0,
    });
    expect(big.x).toBeLessThan(4 - 1 - HERO_RADIUS_M + 0.05);
  });
});
