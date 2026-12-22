import {
  type PlantGeometry,
  averageBladeWidthM,
  bladeClumpGeometry,
  fernGeometry,
  flowerGeometry,
  grassClumpGeometry,
  lightShaftGeometry,
  seededUnit,
} from './world-grass-geometry.model';

function expectConsistent(geometry: PlantGeometry): void {
  const vertices = geometry.positions.length / 3;
  expect(geometry.normals).toHaveLength(geometry.positions.length);
  expect(geometry.uvs).toHaveLength(vertices * 2);
  expect(geometry.indices.length % 3).toBe(0);
  expect(Math.max(...geometry.indices)).toBeLessThan(vertices);
}

describe('Grass geometry model', () => {
  it('builds consistent meshes for every plant', () => {
    for (const geometry of [
      grassClumpGeometry(8),
      flowerGeometry(),
      fernGeometry(),
      lightShaftGeometry([0.55, -1, 0.45]),
    ]) {
      expectConsistent(geometry);
    }
  });

  it('adds blades as the tier asks for more', () => {
    expect(grassClumpGeometry(14).indices.length).toBeGreaterThan(
      grassClumpGeometry(8).indices.length,
    );
  });

  it('marks flower heads in the uv channel so the shader can colour them', () => {
    const heads = flowerGeometry().uvs.filter((value, index) => index % 2 === 0 && value === 1);
    expect(heads.length).toBeGreaterThan(0);
  });

  it('points the light shaft away from the sun', () => {
    const { positions } = lightShaftGeometry([0.55, -1, 0.45]);
    expect(Math.max(...positions.filter((_, index) => index % 3 === 1))).toBeGreaterThan(5);
  });

  it('gives every blade vertex the axis of its own blade, so far blades widen without spreading', () => {
    const clump = bladeClumpGeometry(6, 1, 2);
    expect(clump.pivots).toHaveLength((clump.positions.length / 3) * 2);
    const [lx = 0, , lz = 0, rx = 0, , rz = 0] = clump.positions;
    expect(clump.pivots[0]).toBeCloseTo((lx + rx) / 2);
    expect(clump.pivots[1]).toBeCloseTo((lz + rz) / 2);
    expect(clump.positions).toEqual(grassClumpGeometry(6, 1, 2).positions);
    expect(averageBladeWidthM(2)).toBeCloseTo(averageBladeWidthM() * 2);
  });

  it('keeps the seeded noise stable', () => {
    expect(seededUnit(3)).toBe(seededUnit(3));
  });
});
