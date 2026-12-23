import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { NatureKit } from './world-nature-kit.util';
import {
  footprintLookupFor,
  footprintOfTemplate,
  prepareSceneryFootprints,
} from './world-scenery-footprint.view';
import { SCENERY_KINDS, type SceneryKind, type SceneryPlacement } from './world-scenery.model';

/** Tronco de pé (base em y = 0), deslocado como um modelo do Tripo centrado pela copa. */
function standingTrunk(scene: Scene, name: string, offsetZ: number): Mesh {
  const mesh = CreateCylinder(name, { height: 8, diameter: 1.2, tessellation: 24 }, scene);
  mesh.position.set(0, 4, offsetZ);
  mesh.bakeCurrentTransformIntoVertices();
  return mesh;
}

function kitWith(byKind: Partial<Record<SceneryKind, readonly Mesh[]>>): NatureKit {
  const kit = {} as Record<SceneryKind, readonly Mesh[]>;
  for (const kind of SCENERY_KINDS) kit[kind] = byKind[kind] ?? [];
  return kit;
}

const treeAt = (variant: number): SceneryPlacement => ({
  kind: 'tree',
  x: 0,
  y: 0,
  z: 0,
  scale: 1,
  yawRad: 0,
  variant,
});

describe('Pegada dos templates da natureza', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it('mede o template uma vez e guarda', () => {
    const trunk = standingTrunk(scene, 'tronco', 0.7);
    const first = footprintOfTemplate(trunk, 'trunk');
    expect(first?.offsetZ).toBeCloseTo(0.7, 1);
    expect(first?.radiusM).toBeCloseTo(0.6, 1);
    expect(footprintOfTemplate(trunk, 'trunk')).toBe(first);
  });

  it('escolhe o mesmo modelo da tela pelo sorteio da variante', () => {
    const kit = kitWith({
      tree: [standingTrunk(scene, 'a', 0), standingTrunk(scene, 'b', 1.5)],
    });
    const lookup = footprintLookupFor(kit);
    expect(lookup(treeAt(0))?.offsetZ).toBeCloseTo(0, 1);
    expect(lookup(treeAt(3))?.offsetZ).toBeCloseTo(1.5, 1);
    expect(lookup({ ...treeAt(0), kind: 'grass' })).toBeUndefined();
  });

  it('sem kit não há pegada, e o kit é medido inteiro de uma vez', () => {
    expect(footprintLookupFor(null)(treeAt(0))).toBeUndefined();
    const kit = kitWith({
      tree: [standingTrunk(scene, 'a', 0)],
      rock: [standingTrunk(scene, 'pedra', 0)],
    });
    expect(prepareSceneryFootprints(kit)).toBe(2);
  });
});
