import {
  type PlantGeometry,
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

  it('keeps the seeded noise stable', () => {
    expect(seededUnit(3)).toBe(seededUnit(3));
  });
});
