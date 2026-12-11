import {
  FLOWER_SPECIES,
  PLANT_PAINT,
  flowerKitGeometry,
  speciesGeometry,
} from './world-flower-geometry.model';

describe('Flower geometry model', () => {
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

  it('tags each kit vertex with its species id', () => {
    const kit = flowerKitGeometry();
    expect(kit.species).toHaveLength(kit.positions.length / 3);
    expect(new Set(kit.species)).toEqual(new Set(FLOWER_SPECIES.map((_, id) => id)));
  });

  it('marks a single-species kit as always shown', () => {
    const kit = flowerKitGeometry('florSilvestre');
    expect(new Set(kit.species)).toEqual(new Set([-1]));
  });

  it('paints the daisy with white petals and a yellow centre', () => {
    const paints = new Set(speciesGeometry('margarida').uvs.filter((_, i) => i % 2 === 0));
    expect(paints).toEqual(new Set([PLANT_PAINT.LEAF, PLANT_PAINT.WHITE, PLANT_PAINT.YELLOW]));
  });
});
