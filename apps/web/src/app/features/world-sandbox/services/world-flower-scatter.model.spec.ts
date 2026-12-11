import { FLOWER_SPECIES } from './world-flower-geometry.model';
import { FLOWER_PALETTES, pickSpecies } from './world-flower-scatter.model';

describe('Flower scatter model', () => {
  it('gives every species at least one colour', () => {
    for (const species of FLOWER_SPECIES) {
      expect(FLOWER_PALETTES[species].length).toBeGreaterThan(0);
    }
  });

  it('picks only meadow weeds where the ground has no flower field', () => {
    const weeds = new Set(['denteDeLeao', 'denteDeLeaoSemente', 'margarida', 'trevo', 'tanchagem']);
    for (let i = 0; i < 60; i += 1) {
      expect(weeds.has(pickSpecies(i * 3.1, i * 1.7, 1))).toBe(true);
    }
  });

  it('mixes several species across a flower field and stays deterministic', () => {
    const picks = Array.from({ length: 200 }, (_, i) => pickSpecies(i * 2.3, i * 4.1, 0));
    expect(new Set(picks).size).toBeGreaterThan(3);
    expect(pickSpecies(12.5, -8, 0)).toBe(pickSpecies(12.5, -8, 0));
  });
});
