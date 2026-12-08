import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { buildSceneryColliders, solidPlacements } from './world-scenery-colliders';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';

const placementOf = (kind: SceneryKind, x: number): SceneryPlacement => ({
  kind,
  x,
  y: 1,
  z: 2,
  scale: 1,
  yawRad: 0,
  variant: 0,
});

describe('Scenery colliders', () => {
  it('keeps only trees and rocks as solid obstacles', () => {
    const kinds = solidPlacements(
      (['tree', 'pine', 'rock', 'boulder', 'grass', 'tallGrass', 'fern', 'bush'] as const).map(
        (kind, index) => placementOf(kind, index),
      ),
    ).map((placement) => placement.kind);
    expect(kinds).toEqual(['tree', 'pine', 'rock', 'boulder']);
  });

  it('builds nothing for a chunk without solid scenery', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    expect(buildSceneryColliders(scene, [placementOf('grass', 0)], 'vazio')).toEqual([]);
    scene.dispose();
    engine.dispose();
  });
});
