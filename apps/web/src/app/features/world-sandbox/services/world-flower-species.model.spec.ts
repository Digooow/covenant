import { FLOWER_SPECIES, PLANT_PAINT, speciesGeometry } from './world-flower-species.model';

describe('Flower species model', () => {
  it('builds every species with matching vertex buffers', () => {
    for (const species of FLOWER_SPECIES) {
      const geometry = speciesGeometry(species);
      const vertices = geometry.positions.length / 3;
      expect(vertices).toBeGreaterThan(8);
      expect(geometry.normals).toHaveLength(geometry.positions.length);
      expect(geometry.uvs).toHaveLength(vertices * 2);
      expect(Math.max(...geometry.indices)).toBeLessThan(vertices);
    }
  });

  it('paints the daisy with white petals and a yellow centre', () => {
    const paints = new Set(speciesGeometry('margarida').uvs.filter((_, i) => i % 2 === 0));
    expect(paints).toEqual(new Set([PLANT_PAINT.LEAF, PLANT_PAINT.WHITE, PLANT_PAINT.YELLOW]));
  });

  it('builds a fresh geometry on every call', () => {
    const first = speciesGeometry('papoula');
    const second = speciesGeometry('papoula');
    expect(second).not.toBe(first);
    expect(second.positions).toEqual(first.positions);
  });
});
