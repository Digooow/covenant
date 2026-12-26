import { describe, expect, it } from 'vitest';
import { WORLD_COLLISION } from './world-collision-rules';
import {
  WORLD_FLORA_SCALE,
  WORLD_FLORA_SPECIES_CATALOG,
  WORLD_FLORA_SPECIES_KEYS,
  computeFloraDapM,
  computeFloraHeightM,
  computeFloraTrunkRadiusM,
  resolveFloraStageFromRoll,
  sampleDeterministicFloraSpecimen,
} from './world-flora-scale';

describe('world-flora-scale (MEL-44 escala real determinística)', () => {
  it('reuses collision constants and defines all 16 GDD species with valid bounds', () => {
    expect(WORLD_FLORA_SCALE.MIN_COLLISION_HEIGHT_M).toBe(
      WORLD_COLLISION.MIN_TREE_COLLIDE_HEIGHT_M,
    );
    expect(WORLD_FLORA_SCALE.MIN_TRUNK_RADIUS_M).toBe(WORLD_COLLISION.MIN_TRUNK_RADIUS_M);
    expect(WORLD_FLORA_SPECIES_KEYS).toHaveLength(16);

    for (const key of WORLD_FLORA_SPECIES_KEYS) {
      const spec = WORLD_FLORA_SPECIES_CATALOG[key];
      expect(spec.species).toBe(key);
      expect(spec.minHeightM).toBeGreaterThan(0);
      expect(spec.maxHeightM).toBeGreaterThan(spec.minHeightM);
      expect(spec.kDap).toBeGreaterThanOrEqual(0.02);
      expect(spec.kDap).toBeLessThanOrEqual(0.05);
    }
  });

  it('matches all GDD formula extremes for carvalho and betula', () => {
    const carvalhoMinH = computeFloraHeightM('carvalho', 'adulta', 0);
    expect(carvalhoMinH).toBeCloseTo(20, 6);
    expect(computeFloraDapM('carvalho', carvalhoMinH)).toBeCloseTo(0.9, 6);
    expect(computeFloraTrunkRadiusM('carvalho', carvalhoMinH)).toBeCloseTo(0.45, 6);

    const carvalhoMaxOldH = computeFloraHeightM('carvalho', 'velha', 1);
    expect(carvalhoMaxOldH).toBeCloseTo(33.6, 6);
    expect(computeFloraDapM('carvalho', carvalhoMaxOldH)).toBeCloseTo(1.512, 6);
    expect(computeFloraTrunkRadiusM('carvalho', carvalhoMaxOldH)).toBeCloseTo(0.756, 6);

    const betulaMudaH = computeFloraHeightM('betula', 'muda', 0);
    expect(betulaMudaH).toBeCloseTo(0.8, 6);
    expect(computeFloraDapM('betula', betulaMudaH)).toBeCloseTo(0.02, 6);
    expect(computeFloraTrunkRadiusM('betula', betulaMudaH)).toBe(0);
  });

  it('keeps adult canopy heights strictly within [minHeightM, maxHeightM]', () => {
    const canopySpecies = WORLD_FLORA_SPECIES_KEYS.filter(
      (key) => WORLD_FLORA_SPECIES_CATALOG[key].layer === 'dossel',
    );
    const rolls = [0, 0.125, 0.5, 0.875, 1];

    for (const key of canopySpecies) {
      const spec = WORLD_FLORA_SPECIES_CATALOG[key];
      for (const roll of rolls) {
        const heightM = computeFloraHeightM(key, 'adulta', roll);
        expect(heightM).toBeGreaterThanOrEqual(spec.minHeightM);
        expect(heightM).toBeLessThanOrEqual(spec.maxHeightM);
      }
    }
  });

  it('respects the 2 m trunk collision threshold and minimum 0.12 m radius', () => {
    expect(computeFloraTrunkRadiusM('muda', 1.99)).toBe(0);
    expect(computeFloraTrunkRadiusM('muda', 2)).toBe(WORLD_FLORA_SCALE.MIN_TRUNK_RADIUS_M);
    expect(computeFloraTrunkRadiusM('betula', 12)).toBeCloseTo(0.15, 6);
    expect(computeFloraTrunkRadiusM('carvalho', Number.NaN)).toBe(0);
    expect(computeFloraTrunkRadiusM('carvalho', -5)).toBe(0);
  });

  it('samples identical specimens across two simulated clients for the same inputs', () => {
    const clientA = sampleDeterministicFloraSpecimen(42_026, 128.45, -312.8, 'carvalho');
    const clientB = sampleDeterministicFloraSpecimen(42_026, 128.45, -312.8, 'carvalho');
    expect(clientA).toEqual(clientB);
    expect(clientA.unitRoll).toBeGreaterThanOrEqual(0);
    expect(clientA.unitRoll).toBeLessThan(1);

    const differentSeed = sampleDeterministicFloraSpecimen(42_027, 128.45, -312.8, 'carvalho');
    const differentPos = sampleDeterministicFloraSpecimen(42_026, 129.45, -312.8, 'carvalho');
    const differentSpecies = sampleDeterministicFloraSpecimen(42_026, 128.45, -312.8, 'pinheiro');
    expect(differentSeed.unitRoll).not.toBe(clientA.unitRoll);
    expect(differentPos.unitRoll).not.toBe(clientA.unitRoll);
    expect(differentSpecies.unitRoll).not.toBe(clientA.unitRoll);
  });

  it('clamps invalid rolls, global multipliers, heights and coordinates safely', () => {
    expect(computeFloraHeightM('carvalho', 'adulta', Number.NaN)).toBeCloseTo(20, 6);
    expect(computeFloraHeightM('carvalho', 'adulta', -0.5)).toBeCloseTo(20, 6);
    expect(computeFloraHeightM('carvalho', 'adulta', 2.5)).toBeCloseTo(30, 6);

    expect(computeFloraHeightM('carvalho', 'adulta', 0, 0.2)).toBeCloseTo(14, 6);
    expect(computeFloraHeightM('carvalho', 'adulta', 0, 3)).toBeCloseTo(22, 6);
    expect(computeFloraHeightM('carvalho', 'adulta', 0, Number.NaN)).toBeCloseTo(20, 6);

    expect(computeFloraDapM('carvalho', -10)).toBe(0);
    expect(computeFloraDapM('carvalho', Number.POSITIVE_INFINITY)).toBe(0);

    const invalidPos = sampleDeterministicFloraSpecimen(
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      'gigante',
      5,
    );
    expect(Number.isFinite(invalidPos.heightM)).toBe(true);
    expect(Number.isFinite(invalidPos.dapM)).toBe(true);
    expect(Number.isFinite(invalidPos.trunkRadiusM)).toBe(true);
  });

  it('maps stage rolls across all four bands and clamps out-of-range rolls', () => {
    expect(resolveFloraStageFromRoll(Number.NaN)).toBe('muda');
    expect(resolveFloraStageFromRoll(-1)).toBe('muda');
    expect(resolveFloraStageFromRoll(0.05)).toBe('muda');
    expect(resolveFloraStageFromRoll(0.12)).toBe('jovem');
    expect(resolveFloraStageFromRoll(0.35)).toBe('adulta');
    expect(resolveFloraStageFromRoll(0.85)).toBe('velha');
    expect(resolveFloraStageFromRoll(2)).toBe('velha');
  });
});
