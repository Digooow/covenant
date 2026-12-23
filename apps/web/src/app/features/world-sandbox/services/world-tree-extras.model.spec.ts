import { buildFallingGeometry, buildLitterGeometry } from './world-tree-extras.model';
import { triangleCount } from './world-tree-geometry.util';
import { CARD_KIND_CODE, TREE_MESH_RULES } from './world-tree-mesh.model';
import { growTreeSkeleton } from './world-tree-skeleton.model';

const kinds = (colors: readonly number[]) => new Set(colors.filter((_, i) => i % 4 === 1));

describe('Falling leaves and leaf litter', () => {
  it('drops leaves from the twig tips with the four corners on the same spot', () => {
    const skeleton = growTreeSkeleton('carvalho');
    const geo = buildFallingGeometry(skeleton);
    const reach = Math.max(skeleton.crownRadius[0], skeleton.crownRadius[2]);
    const scaleBy = Math.min(Math.max(reach / TREE_MESH_RULES.litterRefReachM, 0.1), 4);
    expect(triangleCount(geo)).toBe(Math.round(TREE_MESH_RULES.fallingLeaves * scaleBy) * 2);
    expect(kinds(geo.colors)).toEqual(new Set([CARD_KIND_CODE.fall]));
    const first = geo.positions.slice(0, 3);
    expect(geo.positions.slice(9, 12)).toEqual(first);
    expect(first[1]).toBeGreaterThan(skeleton.heightM * 0.3);
    const offset = Math.hypot(geo.normals[0] ?? 0, geo.normals[1] ?? 0);
    expect(offset).toBeLessThan(TREE_MESH_RULES.fallSizeM);
  });

  it('lets the ipê drop flowers as well as leaves', () => {
    const geo = buildFallingGeometry(growTreeSkeleton('ipe'));
    expect(kinds(geo.colors)).toEqual(new Set([CARD_KIND_CODE.fall, CARD_KIND_CODE.fallBloom]));
  });

  it('lays flat litter patches under the crown, just above the ground, facing up', () => {
    const skeleton = growTreeSkeleton('carvalho');
    const geo = buildLitterGeometry(skeleton);
    const crown = Math.max(skeleton.crownRadius[0], skeleton.crownRadius[2]);
    const share = Math.min(crown / TREE_MESH_RULES.litterRefReachM, 4);
    expect(triangleCount(geo)).toBe(Math.round(TREE_MESH_RULES.litterCards * share) * 2);
    const heights = geo.positions.filter((_, i) => i % 3 === 1);
    expect(Math.max(...heights)).toBeLessThan(0.1);
    expect(geo.normals.filter((_, i) => i % 3 === 1).every((ny) => ny === 1)).toBe(true);
    const reach =
      Math.max(skeleton.crownRadius[0], skeleton.crownRadius[2]) + TREE_MESH_RULES.litterSizeM;
    const xs = geo.positions.filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs.map(Math.abs))).toBeLessThan(reach + Math.abs(skeleton.crownCenter[0]));
  });

  it('mixes flower litter under the ipê', () => {
    const geo = buildLitterGeometry(growTreeSkeleton('ipe'));
    expect(kinds(geo.colors)).toEqual(new Set([CARD_KIND_CODE.litter, CARD_KIND_CODE.litterBloom]));
  });
});
