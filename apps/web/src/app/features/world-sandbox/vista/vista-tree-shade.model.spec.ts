import { describe, expect, it } from 'vitest';
import {
  TREE_SHADE,
  type ShadeWindow,
  shadeWindowAt,
  stampTreeShade,
  sunCastOf,
} from './vista-tree-shade.model';

const WINDOW: ShadeWindow = { minX: 0, minZ: 0 };

function treeAt(x: number, z: number, size = 12) {
  const matrices = new Float32Array(16);
  matrices[0] = size;
  matrices[5] = size;
  matrices[10] = size;
  matrices[12] = x;
  matrices[14] = z;
  return {
    matrices,
    count: 1,
    min: [x - size, 0, z - size] as [number, number, number],
    max: [x + size, size, z + size] as [number, number, number],
  };
}

const shadeAt = (map: Uint8Array, x: number, z: number): number => {
  const perMetre = TREE_SHADE.SIZE / TREE_SHADE.SPAN_M;
  return map[Math.floor(z * perMetre) * TREE_SHADE.SIZE + Math.floor(x * perMetre)] ?? 0;
};

describe('mapa de sombra das árvores', () => {
  it('escurece embaixo da copa e deixa o resto claro', () => {
    const map = new Uint8Array(TREE_SHADE.SIZE ** 2);
    stampTreeShade(map, WINDOW, treeAt(1_000, 2_000), { x: 0, z: 0 });
    expect(shadeAt(map, 1_000, 2_000)).toBeGreaterThan(150);
    expect(shadeAt(map, 1_040, 2_000)).toBe(0);
  });

  it('empurra a sombra para o lado oposto do sol', () => {
    const map = new Uint8Array(TREE_SHADE.SIZE ** 2);
    stampTreeShade(map, WINDOW, treeAt(1_000, 2_000, 30), { x: 2, z: 0 });
    expect(shadeAt(map, 1_036, 2_000)).toBeGreaterThan(150);
    expect(shadeAt(map, 1_000, 2_000)).toBeLessThan(shadeAt(map, 1_036, 2_000));
  });

  it('ignora árvore fora da janela e não escreve fora do mapa', () => {
    const map = new Uint8Array(TREE_SHADE.SIZE ** 2);
    stampTreeShade(map, WINDOW, treeAt(-900, 10), { x: 0, z: 0 });
    stampTreeShade(map, WINDOW, treeAt(TREE_SHADE.SPAN_M + 60, 10), { x: 0, z: 0 });
    expect(map.some((value) => value > 0)).toBe(false);
  });

  it('limita o alongamento com o sol baixo', () => {
    const low = sunCastOf({ x: 1, y: -0.01, z: 0 });
    expect(low.x).toBeCloseTo(TREE_SHADE.MAX_STRETCH);
    expect(sunCastOf({ x: 0, y: -1, z: 0 })).toEqual({ x: 0, z: 0 });
  });

  it('anda em passos inteiros, para a sombra não tremer no voo', () => {
    expect(shadeWindowAt(10, 10)).toEqual(shadeWindowAt(200, -200));
    expect(shadeWindowAt(600, 0).minX - shadeWindowAt(0, 0).minX).toBe(TREE_SHADE.STEP_M);
  });
});
