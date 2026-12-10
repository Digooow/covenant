import { type BiomeWeights, type WorldBiome, WORLD_BIOMES } from '@covenant/shared';
import {
  BIOME_FLOOR,
  blendBareGround,
  blendBiomeFloor,
  rockLineAt,
} from './world-biome-ground.model';

function only(biome: WorldBiome): BiomeWeights {
  return Object.fromEntries(
    WORLD_BIOMES.map((entry) => [entry, entry === biome ? 1 : 0]),
  ) as BiomeWeights;
}

describe('Biome floor', () => {
  it('returns each biome floor untouched when it is the only biome', () => {
    for (const biome of WORLD_BIOMES) {
      expect(blendBiomeFloor(only(biome))).toEqual(BIOME_FLOOR[biome]);
    }
  });

  it('blends floor layers linearly between biomes', () => {
    const half = { ...only('floresta'), floresta: 0.5, pantano: 0.5 };
    const floor = new Map(blendBiomeFloor(half));
    expect(floor.get('folhas')).toBeCloseTo(0.35, 9);
    expect(floor.get('musgo')).toBeCloseTo(0.375, 9);
    expect(floor.get('lama')).toBeCloseTo(0.325, 9);
  });

  it('gives swamps mud, forests leaves and volcanic lands stone', () => {
    const layersOf = (biome: WorldBiome) => BIOME_FLOOR[biome].map(([layer]) => layer);
    expect(layersOf('pantano')).toContain('lama');
    expect(layersOf('floresta')).toContain('folhas');
    expect(layersOf('vulcanico')).toContain('chao-pedras');
  });

  it('closes stone and sand floors with bare ground so no grass shows under them', () => {
    expect(blendBareGround(only('deserto'))).toEqual([['areia', 1]]);
    expect(blendBareGround(only('pedreira'))).toEqual([['cascalho', 1]]);
    expect(blendBareGround(only('campo'))).toEqual([]);
  });

  it('turns hilltops into rock early in the quarry and almost never in the green', () => {
    expect(rockLineAt(only('pedreira'))).toBeLessThan(rockLineAt(only('floresta')));
  });
});
