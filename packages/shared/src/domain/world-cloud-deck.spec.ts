import { describe, expect, it } from 'vitest';
import {
  CLOUD_DECK,
  cloudDecksFor,
  deckColumnAt,
  deckDensityAt,
  deckHash,
  deckNoise,
  deckViewAt,
  deckWarpedFrame,
} from './world-cloud-deck';

function coveredShare(coverage: number): number {
  const deck = {
    layer: 'low',
    baseM: 1_500,
    topM: 3_000,
    coverage,
    opacity: 1,
    darkness: 0,
  } as const;
  let covered = 0;
  const samples = 60;
  for (let i = 0; i < samples; i += 1) {
    for (let j = 0; j < samples; j += 1) {
      if (deckDensityAt(deck, i * 3_100 + 17, j * 2_900 - 41) > 0.5) covered += 1;
    }
  }
  return covered / (samples * samples);
}

describe('world-cloud-deck', () => {
  it('só monta a camada quando a cobertura real passa do mínimo', () => {
    expect(cloudDecksFor({ low: 0.2, mid: 0.3, high: 0.1 })).toEqual([]);
    const decks = cloudDecksFor({ low: 1, mid: 0.9, high: 0.6 }, 1);
    expect(decks.map((deck) => deck.layer)).toEqual(['low', 'mid', 'high']);
    const low = decks[0];
    expect(low?.coverage).toBe(1);
    expect((low?.topM ?? 0) - (low?.baseM ?? 0)).toBe(2_200);
    expect(low?.darkness).toBe(1);
    expect(decks[2]?.darkness).toBe(0);
    expect(decks[2]?.opacity).toBeLessThan(1);
  });

  it('cobre o céu na proporção da cobertura real', () => {
    expect(coveredShare(1)).toBeGreaterThan(0.97);
    expect(coveredShare(0.5)).toBeGreaterThan(0.3);
    expect(coveredShare(0.5)).toBeLessThan(0.7);
    expect(coveredShare(0.15)).toBeLessThan(0.2);
  });

  it('dá sempre o mesmo ruído entre 0 e 1', () => {
    expect(deckHash(12, -7)).toBe(deckHash(12, -7));
    for (let i = 0; i < 200; i += 1) {
      const value = deckNoise(i * 0.37 - 20, i * 0.21 + 3);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('fecha a névoa ao mergulhar na camada e abre fora dela', () => {
    const decks = cloudDecksFor({ low: 1, mid: 0, high: 0 });
    const low = decks[0];
    if (!low) throw new Error('camada baixa ausente');
    const middle = (low.baseM + low.topM) / 2;
    const column = deckColumnAt(low, ...deckWarpedFrame(1_200, 900, middle));
    expect(column.topM - middle).toBeGreaterThan(CLOUD_DECK.FADE_M);
    expect(deckViewAt(decks, 1_200, 900, middle).inside).toBeGreaterThan(0.95);
    expect(deckViewAt(decks, 1_200, 900, middle).insideLayer).toBe('low');
    expect(deckViewAt(decks, 100, 200, low.baseM - 10).inside).toBe(0);
    expect(deckViewAt(decks, 100, 200, low.topM + 10).inside).toBe(0);
    const edge = deckViewAt(decks, 100, 200, low.baseM + CLOUD_DECK.FADE_M / 3).inside;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(0.9);
  });

  it('dá altura de verdade à camada: lente fina na borda e cheia no miolo', () => {
    const [deck] = cloudDecksFor({ low: 0.8, mid: 0, high: 0 });
    if (!deck) throw new Error('camada baixa ausente');
    let thin = 0;
    let tall = 0;
    for (let i = 0; i < 400; i += 1) {
      const column = deckColumnAt(deck, i * 517 - 3_000, i * 311 + 90);
      expect(column.bottomM).toBeGreaterThanOrEqual(deck.baseM - 1e-6);
      expect(column.topM).toBeLessThanOrEqual(deck.topM + 1e-6);
      expect(column.topM).toBeGreaterThanOrEqual(column.bottomM);
      const height = column.topM - column.bottomM;
      if (column.density <= 0) expect(height).toBe(0);
      if (column.density > 0.99 && height > (deck.topM - deck.baseM) * 0.6) tall += 1;
      if (column.density > 0 && column.density < 0.5) thin += height;
    }
    expect(tall).toBeGreaterThan(0);
    expect(thin / 400).toBeLessThan(deck.topM - deck.baseM);
  });

  it('acima do topo da lente a câmera está fora da nuvem, mesmo dentro da faixa', () => {
    const decks = cloudDecksFor({ low: 0.8, mid: 0, high: 0 });
    const deck = decks[0];
    if (!deck) throw new Error('camada baixa ausente');
    for (let i = 0; i < 200; i += 1) {
      const x = i * 733 + 11;
      const z = i * 419 - 7;
      const column = deckColumnAt(deck, ...deckWarpedFrame(x, z, deck.baseM + 400));
      if (column.topM + 20 >= deck.topM || column.topM < deck.baseM + 400) continue;
      const above = deckColumnAt(deck, ...deckWarpedFrame(x, z, column.topM + 10));
      if (above.topM >= column.topM + 10) continue;
      expect(deckViewAt(decks, x, z, column.topM + 10).inside).toBe(0);
      return;
    }
    throw new Error('nenhuma coluna baixa encontrada');
  });
});
