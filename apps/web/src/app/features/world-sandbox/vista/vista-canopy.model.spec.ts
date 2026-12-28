import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphereVertexData } from '@babylonjs/core/Meshes/Builders/sphereBuilder.pure';
import { describe, expect, it } from 'vitest';
import type { FarImpostorBatch } from '../services/world-horizon-forest.model';
import { buildCanopyGeometry, splitCanopyBatch } from './vista-canopy.model';

function batchOf(kinds: readonly number[]): FarImpostorBatch {
  const matrices = new Float32Array(kinds.length * 16);
  const meta = new Float32Array(kinds.length * 4);
  kinds.forEach((kind, index) => {
    matrices[index * 16 + 12] = index;
    meta[index * 4 + 2] = kind;
  });
  return {
    matrices,
    meta,
    chunks: new Float32Array(kinds.length * 4),
    count: kinds.length,
    min: [0, 0, 0],
    max: [1, 1, 1],
  };
}

/** De que lado cada triângulo olha em relação à normal dos vértices dele. */
function facingOf(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  indices: ArrayLike<number>,
): number[] {
  const at = (from: ArrayLike<number>, vertex: number) => Vector3.FromArray(from, vertex * 3);
  return Array.from({ length: indices.length / 3 }, (_, triangle) => {
    const [a = 0, b = 0, c = 0] = [0, 1, 2].map((corner) => indices[triangle * 3 + corner]);
    const cross = at(positions, b)
      .subtract(at(positions, a))
      .cross(at(positions, c).subtract(at(positions, a)));
    const side = Vector3.Dot(cross, at(normals, a).add(at(normals, b)).add(at(normals, c)));
    return Math.abs(side) < 1e-6 ? 0 : Math.sign(side);
  });
}

describe('copa 3D de longe', () => {
  it('cabe na caixa da árvore e aponta para índices que existem', () => {
    const { positions, colors, indices, normals } = buildCanopyGeometry(7, 5);
    const vertices = positions.length / 3;
    expect(normals).toHaveLength(positions.length);
    expect(colors).toHaveLength(vertices * 4);
    expect(Math.max(...indices)).toBeLessThan(vertices);
    for (let vertex = 0; vertex < vertices; vertex += 1) {
      expect(Math.abs(positions[vertex * 3] ?? 0)).toBeLessThan(0.7);
      expect(positions[vertex * 3 + 1]).toBeLessThanOrEqual(1);
    }
  });

  it('mostra o lado de fora: do avesso, a copa ficava clara contra o sol e escura a favor', () => {
    const ball = CreateSphereVertexData({ diameter: 1, segments: 4 });
    const reference = facingOf(ball.positions ?? [], ball.normals ?? [], ball.indices ?? []);
    const canopy = buildCanopyGeometry(10, 7);
    const facing = facingOf(canopy.positions, canopy.normals, canopy.indices);
    const wrong = facing.filter((side) => side !== 0 && side !== reference.find((s) => s !== 0));
    expect(wrong).toHaveLength(0);
  });

  it('é leve: menos de 80 triângulos na versão do horizonte', () => {
    expect(buildCanopyGeometry(7, 5).indices.length / 3).toBeLessThan(80);
  });

  it('separa árvores da cobertura sem perder nem mover nenhuma', () => {
    const { trees, cover } = splitCanopyBatch(batchOf([0.5, 0, 0.25, -1]));
    expect(trees?.count).toBe(2);
    expect(cover?.count).toBe(2);
    expect(trees?.matrices[12]).toBe(0);
    expect(trees?.matrices[16 + 12]).toBe(2);
    expect(cover?.matrices[12]).toBe(1);
  });

  it('devolve nulo na parte que não existe', () => {
    expect(splitCanopyBatch(batchOf([1])).cover).toBeNull();
    expect(splitCanopyBatch(batchOf([0])).trees).toBeNull();
  });
});
