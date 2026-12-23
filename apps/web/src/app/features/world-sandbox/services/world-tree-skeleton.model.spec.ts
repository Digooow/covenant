import { TREE_SPECIES_KEYS, growTreeSkeleton, sampleAlong } from './world-tree-skeleton.model';
import { length, normalize, rotateAround, seededRandom } from './world-tree-vec.util';

const topOf = (key: (typeof TREE_SPECIES_KEYS)[number], variant = 0, heightM?: number): number =>
  Math.max(
    ...growTreeSkeleton(key, variant, heightM).branches.flatMap((branch) =>
      branch.points.map((point) => point[1]),
    ),
  );

describe('Procedural tree skeleton', () => {
  it('grows the same tree for the same species and variant', () => {
    expect(growTreeSkeleton('ipe', 3)).toEqual(growTreeSkeleton('ipe', 3));
  });

  it('changes the tree when the variant changes', () => {
    expect(growTreeSkeleton('carvalho', 0)).not.toEqual(growTreeSkeleton('carvalho', 1));
  });

  it.each(TREE_SPECIES_KEYS)(
    'fits %s to the requested height with trunk, limbs and twigs',
    (key) => {
      const skeleton = growTreeSkeleton(key, 0, 9);
      expect(skeleton.heightM).toBe(9);
      expect(topOf(key, 0, 9)).toBeCloseTo(9, 5);
      const levels = new Set(skeleton.branches.map((branch) => branch.level));
      expect([...levels].sort()).toEqual([0, 1, 2, 3]);
      expect(skeleton.branches.filter((branch) => branch.level === 3).length).toBeGreaterThan(100);
    },
  );

  it('keeps a wide crown above the trunk for the leaf lighting', () => {
    const skeleton = growTreeSkeleton('carvalho');
    expect(skeleton.crownCenter[1]).toBeGreaterThan(skeleton.heightM * 0.4);
    expect(skeleton.crownRadius[0]).toBeGreaterThan(skeleton.heightM * 0.25);
  });

  it('plants the trunk below the ground so a big tree stands on a slope', () => {
    const skeleton = growTreeSkeleton('carvalho', 0, 30);
    const trunk = skeleton.branches.find((branch) => branch.level === 0);
    const base = trunk?.points[0] ?? [0, 0, 0];
    expect(base[1]).toBeLessThan(-(trunk?.radii[0] ?? 0));
  });

  it('thins every branch toward its tip', () => {
    for (const branch of growTreeSkeleton('ipe').branches) {
      expect(branch.radii.at(-1) ?? 0).toBeLessThan(branch.radii[0] ?? 0);
    }
  });

  it('samples a point and a unit direction along a polyline', () => {
    const sample = sampleAlong(
      [
        [0, 0, 0],
        [0, 2, 0],
      ],
      0.25,
    );
    expect(sample.at).toEqual([0, 0.5, 0]);
    expect(sample.dir).toEqual([0, 1, 0]);
  });

  it('rotates vectors and draws reproducible random numbers', () => {
    const turned = rotateAround([1, 0, 0], [0, 1, 0], Math.PI / 2);
    expect(turned[2]).toBeCloseTo(-1, 6);
    expect(length(normalize([3, 4, 0]))).toBeCloseTo(1, 9);
    const a = seededRandom(7);
    const b = seededRandom(7);
    expect([a(), a()]).toEqual([b(), b()]);
  });
});
