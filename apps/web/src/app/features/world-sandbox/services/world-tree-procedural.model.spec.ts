import {
  cardAmountsForLook,
  cardAmountsForSeason,
  proceduralSlot,
  readProceduralTreeMode,
  speciesFromMaterialName,
} from './world-tree-procedural.model';

const season = (spring: number, summer: number, autumn: number, winter: number) => ({
  spring,
  summer,
  autumn,
  winter,
});

describe('Procedural tree mode and seasons', () => {
  it('turns on only with ?arvores=procedural and reads a valid foliage lock', () => {
    expect(readProceduralTreeMode('')).toBeNull();
    expect(readProceduralTreeMode('?arvores=tripo')).toBeNull();
    expect(readProceduralTreeMode('?arvores=procedural')).toEqual({ look: null });
    expect(readProceduralTreeMode('?arvores=procedural&folhagem=flor')).toEqual({ look: 'flor' });
    expect(readProceduralTreeMode('?arvores=procedural&folhagem=x')).toEqual({ look: null });
  });

  it('alternates oak and ipê across the draw slots, each with its own variant', () => {
    expect(proceduralSlot(0)).toEqual({ key: 'carvalho', variant: 0 });
    expect(proceduralSlot(1)).toEqual({ key: 'ipe', variant: 1 });
  });

  it('locks summer, autumn, flowering and winter looks', () => {
    expect(cardAmountsForLook('carvalho', 'verao')[0]).toBe(1);
    expect(cardAmountsForLook('carvalho', 'outono')[2]).toBe(1);
    expect(cardAmountsForLook('carvalho', 'inverno').slice(0, 3)).toEqual([0, 0, 0]);
    expect(cardAmountsForLook('ipe', 'flor')[1]).toBe(1);
    expect(cardAmountsForLook('carvalho', 'flor')[1]).toBe(0);
    expect(readProceduralTreeMode('?arvores=procedural&folhagem=outono')).toEqual({
      look: 'outono',
    });
  });

  it('drops oak leaves through autumn and winter and makes the ipê bloom bare', () => {
    const summer = cardAmountsForSeason('carvalho', season(0, 1, 0, 0));
    expect(summer[0]).toBe(1);
    expect(summer[2]).toBeLessThan(0.1);
    expect(cardAmountsForSeason('carvalho', season(0, 0, 0, 1)).slice(0, 3)).toEqual([0, 0, 0]);
    const autumn = cardAmountsForSeason('carvalho', season(0, 0, 1, 0));
    expect(autumn[0]).toBeGreaterThan(0);
    expect(autumn[0]).toBeLessThan(1);
    expect(autumn[2]).toBe(1);
    expect(autumn[3]).toBe(1);
    const ipeWinter = cardAmountsForSeason('ipe', season(0, 0, 0, 1));
    expect(ipeWinter[0]).toBe(0);
    expect(ipeWinter[1]).toBe(1);
  });

  it('reads the species back from the material name', () => {
    expect(speciesFromMaterialName('arvore-proc-ipe-3-ultra-folhas')).toBe('ipe');
    expect(speciesFromMaterialName('arvore-proc-bambu-1-ultra-folhas')).toBeNull();
    expect(speciesFromMaterialName('env_arvore_ipe-ultra')).toBeNull();
  });
});
