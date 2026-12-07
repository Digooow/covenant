import { WORLD_BIOMES } from '@covenant/shared';
import { BIOME_GROUND, blendBiomeGround } from './world-biome-ground.model';

const ONLY = (biome: (typeof WORLD_BIOMES)[number]) =>
  Object.fromEntries(WORLD_BIOMES.map((entry) => [entry, entry === biome ? 1 : 0])) as Record<
    (typeof WORLD_BIOMES)[number],
    number
  >;

describe('Biome ground', () => {
  it('returns each biome ground untouched when it is the only biome', () => {
    for (const biome of WORLD_BIOMES) {
      expect(blendBiomeGround(ONLY(biome))).toEqual(BIOME_GROUND[biome]);
    }
  });

  it('blends shares and grass tint linearly between biomes', () => {
    const half = { ...ONLY('campo'), campo: 0.5, deserto: 0.5 };
    const ground = blendBiomeGround(half);
    expect(ground.sand).toBeCloseTo(BIOME_GROUND.deserto.sand / 2, 9);
    expect(ground.tint[0]).toBeCloseTo(
      (BIOME_GROUND.campo.tint[0] + BIOME_GROUND.deserto.tint[0]) / 2,
      9,
    );
  });

  it('paints quarries with rock, deserts with sand and forests with dark floor', () => {
    expect(BIOME_GROUND.pedreira.rock).toBeGreaterThan(BIOME_GROUND.campo.rock);
    expect(BIOME_GROUND.deserto.sand).toBeGreaterThan(0.5);
    expect(BIOME_GROUND.floresta.tint[1]).toBeLessThan(BIOME_GROUND.campo.tint[1]);
  });
});
