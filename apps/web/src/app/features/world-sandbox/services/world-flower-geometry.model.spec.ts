import { farFlowerGeometry, flowerKitGeometry } from './world-flower-geometry.model';
import { FLOWER_SPECIES, PLANT_PAINT, speciesGeometry } from './world-flower-species.model';

describe('Flower geometry model', () => {
  it('tags each kit vertex with its species id', () => {
    const kit = flowerKitGeometry();
    expect(kit.species).toHaveLength(kit.positions.length / 3);
    expect(new Set(kit.species)).toEqual(new Set(FLOWER_SPECIES.map((_, id) => id)));
  });

  it('marks a single-species kit as always shown', () => {
    const kit = flowerKitGeometry('florSilvestre');
    expect(new Set(kit.species)).toEqual(new Set([-1]));
  });

  it('stacks every species into one kit with shifted indices', () => {
    const kit = flowerKitGeometry();
    const total = FLOWER_SPECIES.reduce(
      (sum, species) => sum + speciesGeometry(species).positions.length / 3,
      0,
    );
    expect(kit.positions.length / 3).toBe(total);
    expect(Math.max(...kit.indices)).toBeLessThan(total);
  });

  it('builds the far flower as one always-shown clump with tinted blooms', () => {
    const far = farFlowerGeometry();
    expect(new Set(far.species)).toEqual(new Set([-1]));
    expect(far.species).toHaveLength(far.positions.length / 3);
    expect(far.uvs.filter((_, i) => i % 2 === 0)).toContain(PLANT_PAINT.TINT);
  });
});
