import { WORLD_BIOMES, type WorldBiome } from '@covenant/shared';
import { BIOME_ECOLOGY, SCENERY_KINDS, type SceneryKind } from './world-biome-catalog.model';

function kindsOf(biome: WorldBiome): ReadonlySet<SceneryKind> {
  const { props, cover } = BIOME_ECOLOGY[biome];
  return new Set([...props, ...cover].map(([kind]) => kind));
}

const TREES: readonly SceneryKind[] = ['tree', 'pine'];
const STONES: readonly SceneryKind[] = ['rock', 'boulder'];

describe('Biome catalog', () => {
  it('keeps trees out of the stone, sand and open grass biomes', () => {
    for (const biome of ['pedreira', 'deserto', 'vulcanico', 'planicie', 'capimAlto'] as const) {
      for (const tree of TREES) expect(kindsOf(biome).has(tree)).toBe(false);
    }
  });

  it('keeps stones out of every green biome', () => {
    const green = WORLD_BIOMES.filter((biome) => BIOME_ECOLOGY[biome].bareGround === null);
    for (const biome of green) {
      for (const stone of STONES) expect(kindsOf(biome).has(stone)).toBe(false);
    }
  });

  it('grows flowers only in the flower field and the open grove', () => {
    const flowering = WORLD_BIOMES.filter((biome) => BIOME_ECOLOGY[biome].carpet[2] > 0);
    expect(flowering).toEqual(['campoFlorido', 'bosque']);
    expect(kindsOf('capimAlto')).toEqual(new Set(['tallGrass']));
  });

  it('keeps every odds table below one roll per hex', () => {
    for (const { props, cover } of Object.values(BIOME_ECOLOGY)) {
      for (const odds of [props, cover]) {
        expect(odds.reduce((sum, [, chance]) => sum + chance, 0)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('describes every biome and only known scenery kinds', () => {
    expect(Object.keys(BIOME_ECOLOGY).sort()).toEqual([...WORLD_BIOMES].sort());
    for (const biome of WORLD_BIOMES) {
      for (const kind of kindsOf(biome)) expect(SCENERY_KINDS).toContain(kind);
    }
  });
});
