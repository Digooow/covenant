import { describe, expect, it } from 'vitest';
import { METEOR_SHOWERS, activeMeteorShowers } from './sky-meteor-showers';

describe('sky-meteor-showers', () => {
  it('lista as oito chuvas principais', () => {
    expect(METEOR_SHOWERS).toHaveLength(8);
  });

  it('acha as Gemínidas no pico com a taxa cheia', () => {
    const [geminids] = activeMeteorShowers(Date.parse('2026-12-14T00:00:00Z'));
    expect(geminids?.shower.id).toBe('geminids');
    expect(geminids?.hourlyRate).toBeCloseTo(150, 0);
  });

  it('acha as Quadrântidas atravessando a virada do ano', () => {
    const ids = activeMeteorShowers(Date.parse('2026-12-30T00:00:00Z')).map((a) => a.shower.id);
    expect(ids).toContain('quadrantids');
  });

  it('não acha nada fora das janelas', () => {
    expect(activeMeteorShowers(Date.parse('2026-03-15T00:00:00Z'))).toEqual([]);
  });
});
