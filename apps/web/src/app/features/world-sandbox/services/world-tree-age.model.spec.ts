import {
  AGE_CLASSES,
  distinctTreeSlots,
  treeProfile,
  weightedTreeSlots,
} from './world-tree-age.model';
import { buildBarkGeometry, buildCardGeometry, TREE_DETAIL } from './world-tree-mesh.model';
import { triangleCount } from './world-tree-geometry.util';
import { growTreeSkeleton } from './world-tree-skeleton.model';

const ageOf = (key: string) => AGE_CLASSES.find((age) => age.key === key) ?? AGE_CLASSES[0]!;
const heights = AGE_CLASSES.map((age) => age.heightM);

describe('Tree life stages', () => {
  it('goes from a half-metre sprout to a giant of about 100 m with the per-tree scale', () => {
    expect(Math.min(...heights) * 0.88).toBeLessThanOrEqual(0.5);
    expect(Math.max(...heights) * 1.32).toBeGreaterThanOrEqual(100);
  });

  it('draws mostly young and adult trees, few old ones and rare giants', () => {
    const slots = weightedTreeSlots();
    const share = (key: string) =>
      slots.filter((slot) => slot.age.key === key).length / slots.length;
    expect(slots.length).toBeGreaterThan(1000);
    expect(share('adulta')).toBeGreaterThan(share('velha'));
    expect(share('gigante')).toBeGreaterThan(0);
    expect(share('gigante')).toBeLessThan(0.01);
    expect(new Set(slots.map((slot) => slot.key))).toEqual(new Set(['carvalho', 'ipe']));
  });

  it('builds one form per species, stage and variant', () => {
    const distinct = distinctTreeSlots();
    const expected = AGE_CLASSES.reduce((sum, age) => sum + age.variants * 2, 0);
    expect(distinct).toHaveLength(expected);
  });

  it('gives a sprout few branch levels and a giant a thick trunk and big leaf cards', () => {
    const sprout = treeProfile('ipe', ageOf('broto'));
    const giant = treeProfile('ipe', ageOf('gigante'));
    expect(sprout.levels.length).toBeLessThan(giant.levels.length);
    expect(giant.trunkRadius).toBeGreaterThan(sprout.trunkRadius);
    expect(giant.leafSizeM).toBeGreaterThan(sprout.leafSizeM);
  });

  it('keeps the giant inside a triangle budget up close', () => {
    const age = ageOf('gigante');
    const skeleton = growTreeSkeleton('carvalho', 0, age.heightM, treeProfile('carvalho', age));
    const total =
      triangleCount(buildBarkGeometry(skeleton, TREE_DETAIL.ultra)) +
      triangleCount(buildCardGeometry(skeleton, TREE_DETAIL.ultra, 'leaf'));
    expect(total).toBeLessThan(45_000);
  });
});
