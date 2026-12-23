import { describe, expect, it } from 'vitest';
import { WORLD_SYNC_LIMITS } from '../schemas/world-sync.schemas';
import { FLIGHT_CEILING, ceilingLimitedClimb } from './world-flight-ceiling';

describe('ceilingLimitedClimb', () => {
  it('usa o mesmo teto do servidor, 12 km', () => {
    expect(FLIGHT_CEILING.CEILING_M).toBe(12_000);
    expect(WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M).toBe(12_000);
  });

  it('deixa subir com força total longe do teto', () => {
    expect(ceilingLimitedClimb(5_000, 14)).toBe(14);
  });

  it('perde força aos poucos no último quilômetro', () => {
    const half = ceilingLimitedClimb(FLIGHT_CEILING.CEILING_M - 500, 14);
    const near = ceilingLimitedClimb(FLIGHT_CEILING.CEILING_M - 50, 14);
    expect(half).toBeCloseTo(7, 5);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(half);
  });

  it('para no teto e acima dele', () => {
    expect(ceilingLimitedClimb(FLIGHT_CEILING.CEILING_M, 14)).toBe(0);
    expect(ceilingLimitedClimb(FLIGHT_CEILING.CEILING_M + 10, 14)).toBe(0);
  });

  it('nunca segura a descida', () => {
    expect(ceilingLimitedClimb(FLIGHT_CEILING.CEILING_M, -14)).toBe(-14);
  });
});
