import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bushShells, isBushShell } from './gpu-bush-shell.util';

describe('bushShells', () => {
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

  it('segue a forma do arbusto com 320 e 80 triângulos e o material dele', () => {
    const bush = MeshBuilder.CreateSphere('arbusto', { diameterX: 2, diameterY: 1, diameterZ: 2 });
    bush.material = new StandardMaterial('folha', scene);
    const shells = bushShells(bush);
    expect(shells.map((shell) => shell.getTotalIndices() / 3)).toEqual([320, 80]);
    for (const shell of shells) {
      const { maximum } = shell.getBoundingInfo().boundingBox;
      expect(maximum.x).toBeCloseTo(0.94, 1);
      expect(maximum.y).toBeCloseTo(0.47, 1);
      expect(shell.material).toBe(bush.material);
      expect(shell.isVisible).toBe(false);
      expect(isBushShell(shell)).toBe(true);
    }
    expect(isBushShell(bush)).toBe(false);
  });

  it('cada face tem uma cor só, tirada de uma folha', () => {
    const bush = MeshBuilder.CreateSphere('arbusto', { diameter: 1 });
    const [shell] = bushShells(bush);
    const uvs = shell?.getVerticesData(VertexBuffer.UVKind) ?? [];
    for (let face = 0; face < uvs.length; face += 6) {
      expect([uvs[face + 2], uvs[face + 4]]).toEqual([uvs[face], uvs[face]]);
    }
  });
});
