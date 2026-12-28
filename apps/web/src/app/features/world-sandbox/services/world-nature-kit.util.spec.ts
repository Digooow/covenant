import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type NatureKit,
  type NatureKitTemplates,
  releaseNatureKitCpuGeometry,
} from './world-nature-kit.util';
import { createPlantCardTemplates, plantCardModels } from './world-plant-cards.view';
import { createBatchMesh } from './world-scenery-batch-mesh';
import { SCENERY_KINDS } from './world-scenery.model';

function kitWith(meshes: readonly Mesh[]): NatureKit {
  const empty = Object.fromEntries(SCENERY_KINDS.map((kind) => [kind, []]));
  return { ...empty, tallGrass: meshes } as unknown as NatureKitTemplates;
}

describe('releaseNatureKitCpuGeometry', () => {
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

  it('frees the JS copy of a model and keeps its triangle count', () => {
    const box = MeshBuilder.CreateBox('modelo', {}, scene);
    const indices = box.getTotalIndices();
    releaseNatureKitCpuGeometry(kitWith([box]));
    expect(box.getIndices()).toHaveLength(0);
    expect(box.getTotalIndices()).toBe(indices);
  });

  it('keeps the far plant cards drawable: wheat, tufts and flowers must not vanish', () => {
    const cards = [...createPlantCardTemplates(scene, plantCardModels(), () => undefined).values()];
    const before = cards.map((card) => card.getTotalIndices());
    releaseNatureKitCpuGeometry(kitWith(cards));
    releaseNatureKitCpuGeometry(kitWith(cards));
    expect(cards.map((card) => card.getTotalIndices())).toEqual(before);
    const batches = cards.map((card, i) => createBatchMesh(card, `lote-${i}`));
    expect(batches.every((batch) => (batch?.getTotalIndices() ?? 0) > 0)).toBe(true);
  });
});
