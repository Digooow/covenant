import { describe, expect, it } from 'vitest';
import { FLAT_SLOPE, packSlope, slopeReader, unpackSlope } from './world-grass-slope.model';

describe('inclinação do chão por tufo', () => {
  it('guarda os dois eixos em um número só', () => {
    const [x, z] = unpackSlope(Math.fround(packSlope([0.35, -1.2])));
    expect(x).toBeCloseTo(0.35, 2);
    expect(z).toBeCloseTo(-1.2, 2);
    expect(unpackSlope(FLAT_SLOPE)).toEqual([0, 0]);
    expect(unpackSlope(packSlope([9, -9]))).toEqual([2, -2]);
  });

  it('mistura a inclinação dos quatro cantos', () => {
    const corners = Float32Array.from([0, 0, 1, 0, 0, 2, 1, 2]);
    const read = slopeReader(corners, { originX: 10, originZ: 20, sampleM: 4, steps: 1 });
    expect(read(12, 22)).toEqual([0.5, 1]);
    expect(read(14, 24)).toEqual([1, 2]);
    expect(read(0, 0)).toEqual([0, 0]);
  });
});
