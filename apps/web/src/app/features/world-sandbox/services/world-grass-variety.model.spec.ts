import {
  clumpHeightFactor,
  herbTint,
  meadowHeightAt,
  meadowTint,
  patchNoise,
  valueNoise,
} from './world-grass-variety.model';

const grid = (size: number, step: number) =>
  Array.from({ length: size * size }, (_, i) => [(i % size) * step, Math.floor(i / size) * step]);

describe('Grass variety model', () => {
  it('returns smooth noise in 0..1 that changes little between close points', () => {
    for (const [x, z] of grid(12, 3.7)) {
      const value = valueNoise(x ?? 0, z ?? 0, 10, 5);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      expect(Math.abs(value - valueNoise((x ?? 0) + 0.05, z ?? 0, 10, 5))).toBeLessThan(0.05);
    }
    expect(patchNoise(3, 4, 15, 1)).toBe(patchNoise(3, 4, 15, 1));
  });

  it('mixes short lawn and tall meadow patches and grows taller in dry and forest ground', () => {
    const heights = grid(20, 6).map(([x, z]) => meadowHeightAt(x ?? 0, z ?? 0, 0, 0));
    expect(Math.min(...heights)).toBeLessThan(0.6);
    expect(Math.max(...heights)).toBeGreaterThan(1);
    expect(meadowHeightAt(10, 10, 1, 1)).toBeGreaterThan(meadowHeightAt(10, 10, 0, 0));
  });

  it('lets a few clumps stand well above their neighbours', () => {
    const factors = grid(40, 0.37).map(([x, z]) => clumpHeightFactor(x ?? 0, z ?? 0, 0));
    const tall = factors.filter((factor) => factor > 1.3).length;
    expect(tall).toBeGreaterThan(0);
    expect(tall / factors.length).toBeLessThan(0.15);
  });

  it('paints several distinct greens, olives and yellows across the meadow', () => {
    const tints = grid(30, 4.1).map(([x, z]) => meadowTint(x ?? 0, z ?? 0, 0));
    const ratios = tints.map(([r, g]) => r / g);
    expect(Math.max(...ratios) - Math.min(...ratios)).toBeGreaterThan(0.28);
    const dry = meadowTint(8, 8, 1);
    expect(dry[0]).toBeGreaterThan(dry[2] * 1.45);
  });

  it('picks every colour of a herb palette somewhere in the field', () => {
    const palette = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as const;
    const seen = new Set(
      grid(25, 3.3).map(([x, z]) => herbTint(x ?? 0, z ?? 0, palette, 9).findIndex((c) => c > 0)),
    );
    expect(seen.size).toBe(3);
  });
});
