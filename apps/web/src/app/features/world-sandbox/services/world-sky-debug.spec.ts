import { describe, expect, it } from 'vitest';
import { parseSkyDebugOverrides } from './world-sky-debug';

describe('parseSkyDebugOverrides', () => {
  it('fixa o instante e a condição pela URL', () => {
    const now = Date.parse('2026-12-22T00:00:00Z');
    const parsed = parseSkyDebugOverrides('?ceuHora=2026-12-21T23:00:00Z&clima=rain', now);
    expect(parsed.clockOffsetMs).toBe(-3_600_000);
    expect(parsed.condition).toBe('rain');
  });

  it('ignora valores inválidos ou ausentes', () => {
    expect(parseSkyDebugOverrides('?ceuHora=ontem&clima=granizo', 0)).toEqual({
      clockOffsetMs: 0,
      condition: null,
      hideSky: false,
    });
    expect(parseSkyDebugOverrides('', 0).condition).toBeNull();
  });

  it('esconde o domo do céu com ?semCeu', () => {
    expect(parseSkyDebugOverrides('?semCeu', 0).hideSky).toBe(true);
    expect(parseSkyDebugOverrides('?ceuHora=2026-12-26T01:14:00Z', 0).hideSky).toBe(false);
  });
});
