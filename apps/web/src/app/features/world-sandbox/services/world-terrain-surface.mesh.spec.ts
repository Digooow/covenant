import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import { createTerrainMesh } from './world-terrain-surface.mesh';

describe('createTerrainMesh', () => {
  it('keeps size and bounds but drops the browser copy of the vertices once uploaded', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const quad = {
      positions: new Float32Array([0, 0, 0, 4, 0, 0, 0, 1, 4, 4, 2, 4]),
      normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
      splat: TERRAIN_SPLAT_ATTRIBUTES.map(() => new Float32Array(16)),
      bounds: { min: [0, 0, 0], max: [4, 2, 4] },
    } as const;
    const mesh = createTerrainMesh(scene, 'chunk', quad, new StandardMaterial('m', scene), 1);
    expect(mesh.getTotalVertices()).toBe(4);
    expect(mesh.getTotalIndices()).toBe(6);
    expect(mesh.subMeshes).toHaveLength(1);
    expect(mesh.subMeshes[0]?.indexCount).toBe(6);
    expect(mesh.getBoundingInfo().boundingBox.minimumWorld.y).toBe(-1);
    expect(mesh.getVerticesData(VertexBuffer.PositionKind)).toBeNull();
    expect(mesh.isVerticesDataPresent(VertexBuffer.PositionKind)).toBe(true);
    scene.dispose();
    engine.dispose();
  });
});
