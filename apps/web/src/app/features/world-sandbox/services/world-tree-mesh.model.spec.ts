import { buildFallingGeometry, buildLitterGeometry } from './world-tree-extras.model';
import { mergeGeometry, triangleCount } from './world-tree-geometry.util';
import {
  CARD_KIND_CODE,
  TREE_DETAIL,
  buildBarkGeometry,
  buildCardGeometry,
  resampleIndices,
} from './world-tree-mesh.model';
import { growTreeSkeleton } from './world-tree-skeleton.model';

const skeleton = growTreeSkeleton('ipe', 2);

describe('Procedural tree mesh', () => {
  it('keeps every detail level inside its triangle budget', () => {
    const budgets = { ultra: 16_000, balanced: 7_000, lite: 4_500, far: 1_500 } as const;
    for (const [tier, budget] of Object.entries(budgets) as [keyof typeof budgets, number][]) {
      const detail = TREE_DETAIL[tier];
      const total =
        triangleCount(buildBarkGeometry('ipe', skeleton, detail)) +
        triangleCount(buildCardGeometry('ipe', skeleton, detail, 'leaf')) +
        triangleCount(buildCardGeometry('ipe', skeleton, detail, 'bloom')) +
        triangleCount(buildFallingGeometry('ipe', skeleton)) +
        triangleCount(buildLitterGeometry('ipe', skeleton));
      expect(total).toBeLessThan(budget);
    }
  });

  it('writes matching vertex streams and valid indices', () => {
    const geo = buildCardGeometry('ipe', skeleton, TREE_DETAIL.ultra, 'leaf');
    const vertices = geo.positions.length / 3;
    expect(geo.normals).toHaveLength(vertices * 3);
    expect(geo.uvs).toHaveLength(vertices * 2);
    expect(geo.colors).toHaveLength(vertices * 4);
    expect(Math.max(...geo.indices)).toBeLessThan(vertices);
  });

  it('tags bark, leaves and blooms in the vertex colour for the shader', () => {
    const kindOf = (colors: readonly number[]) => new Set(colors.filter((_, i) => i % 4 === 1));
    expect(kindOf(buildBarkGeometry('ipe', skeleton, TREE_DETAIL.far).colors)).toEqual(
      new Set([CARD_KIND_CODE.bark]),
    );
    expect(kindOf(buildCardGeometry('ipe', skeleton, TREE_DETAIL.far, 'leaf').colors)).toEqual(
      new Set([CARD_KIND_CODE.leaf]),
    );
    expect(kindOf(buildCardGeometry('ipe', skeleton, TREE_DETAIL.far, 'bloom').colors)).toEqual(
      new Set([CARD_KIND_CODE.bloom]),
    );
  });

  it('keeps the far cards in the same places as the near ones (same silhouette)', () => {
    const near = buildCardGeometry(
      'carvalho',
      growTreeSkeleton('carvalho'),
      TREE_DETAIL.ultra,
      'leaf',
    );
    const far = buildCardGeometry(
      'carvalho',
      growTreeSkeleton('carvalho'),
      TREE_DETAIL.far,
      'leaf',
    );
    const seasonRolls = (colors: readonly number[]) => colors.filter((_, i) => i % 4 === 0);
    const nearRolls = new Set(seasonRolls(near.colors));
    expect(far.positions.length).toBeLessThan(near.positions.length);
    expect(seasonRolls(far.colors).every((roll) => nearRolls.has(roll))).toBe(true);
  });

  it('gives the oak no flower cards', () => {
    const oak = growTreeSkeleton('carvalho');
    expect(triangleCount(buildCardGeometry('carvalho', oak, TREE_DETAIL.ultra, 'bloom'))).toBe(0);
  });

  it('resamples a polyline keeping both ends', () => {
    expect(resampleIndices(11, 1)).toHaveLength(11);
    const half = resampleIndices(11, 0.5);
    expect(half[0]).toBe(0);
    expect(half.at(-1)).toBe(10);
    expect(half.length).toBeLessThan(11);
  });

  it('merges two meshes shifting the second index list', () => {
    const one = {
      positions: [0, 0, 0],
      normals: [0, 1, 0],
      uvs: [0, 0],
      colors: [0, 0, 0, 1],
      indices: [0],
    };
    const merged = mergeGeometry(one, one);
    expect(merged.indices).toEqual([0, 1]);
    expect(merged.positions).toHaveLength(6);
  });
});
