import { bladeClumpGeometry } from './world-grass-geometry.model';
import { BLADE_LOD_M, appendBladeLods, bladeLodAt } from './world-grass-blade-lod.model';

function coveredWidth(positions: readonly number[], indices: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a = 0, b = 0] = [indices[i], indices[i + 1]];
    total += Math.hypot(
      (positions[a * 3] ?? 0) - (positions[b * 3] ?? 0),
      (positions[a * 3 + 2] ?? 0) - (positions[b * 3 + 2] ?? 0),
    );
  }
  return total;
}

describe('grass blade lods', () => {
  const clump = bladeClumpGeometry(15, 1, 2);
  const before = clump.indices.length;
  const lods = appendBladeLods(clump, 5);
  const slice = ({ start, count }: { start: number; count: number }) =>
    clump.indices.slice(start, start + count);

  it('keeps the near clump untouched and one triangle for every blade in the middle', () => {
    expect(lods.full).toEqual({ start: 0, count: before });
    expect(lods.straight.count).toBe(15 * 3);
  });

  it('covers the same ground from afar with a third of the triangles', () => {
    expect(lods.grouped.count).toBe(5 * 3);
    const all = coveredWidth(clump.positions, slice(lods.straight));
    const grouped = coveredWidth(clump.positions, slice(lods.grouped));
    expect(grouped / all).toBeGreaterThan(0.9);
    expect(grouped / all).toBeLessThan(1.15);
  });

  it('gives every new vertex its normal, uv and blade axis', () => {
    const vertices = clump.positions.length / 3;
    expect(clump.normals).toHaveLength(vertices * 3);
    expect(clump.uvs).toHaveLength(vertices * 2);
    expect(clump.pivots).toHaveLength(vertices * 2);
    expect(Math.max(...clump.indices)).toBeLessThan(vertices);
  });

  it('picks the range by camera distance and does not flicker at the edge', () => {
    const { straightM, groupedM } = BLADE_LOD_M;
    expect(bladeLodAt(lods, 5)).toBe(lods.full);
    expect(bladeLodAt(lods, straightM + 1)).toBe(lods.straight);
    expect(bladeLodAt(lods, groupedM + 1)).toBe(lods.grouped);
    expect(bladeLodAt(lods, groupedM - 1, lods.grouped)).toBe(lods.grouped);
    expect(bladeLodAt(lods, straightM - 1, lods.straight)).toBe(lods.straight);
    expect(bladeLodAt(lods, 5, lods.straight)).toBe(lods.full);
  });
});
