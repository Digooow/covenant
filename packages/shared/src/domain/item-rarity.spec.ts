import { describe, expect, it } from 'vitest';
import {
  RARITY_TIER_SPECS,
  ROLLABLE_RARITY_TIERS,
  clampQuality,
  materialQuality,
  mergeStackQuality,
  pickRarityTier,
  qualityBandOf,
  rarityChances,
} from './item-rarity';

describe('item-rarity', () => {
  it('mantém as chances base do GDD e soma 1 entre os níveis sorteáveis', () => {
    const total = ROLLABLE_RARITY_TIERS.reduce(
      (sum, tier) => sum + RARITY_TIER_SPECS[tier].baseChance,
      0,
    );
    expect(total).toBeCloseTo(1, 6);
    expect(RARITY_TIER_SPECS.lendario.baseChance).toBeCloseTo(0.001, 6);
    expect(RARITY_TIER_SPECS.unico.baseChance).toBe(0);
  });

  it('perto da praça devolve exatamente as chances base', () => {
    const chances = rarityChances({ danger: 0, oldGrowth: 0, affinity: 1 });
    expect(chances.comum).toBeCloseTo(0.7, 6);
    expect(chances.lendario).toBeCloseTo(0.001, 6);
  });

  it('longe da praça e na mata velha bate com o exemplo do GDD', () => {
    const chances = rarityChances({ danger: 6, oldGrowth: 1, affinity: 1 });
    expect(chances.comum).toBeCloseTo(0.31, 2);
    expect(chances.incomum).toBeCloseTo(0.365, 3);
    expect(chances.raro).toBeCloseTo(0.23, 2);
    expect(chances.ultraRaro).toBeCloseTo(0.085, 3);
    expect(chances.lendario).toBeCloseTo(0.0093, 4);
  });

  it('limita perigo e idade da mata às faixas válidas', () => {
    const capped = rarityChances({ danger: 50, oldGrowth: 9, affinity: 1 });
    const max = rarityChances({ danger: 6, oldGrowth: 1, affinity: 1 });
    expect(capped).toEqual(max);
  });

  it('escolhe o nível pelo número sorteado', () => {
    const chances = rarityChances({ danger: 0, oldGrowth: 0, affinity: 1 });
    expect(pickRarityTier(chances, 0)).toBe('comum');
    expect(pickRarityTier(chances, 0.69)).toBe('comum');
    expect(pickRarityTier(chances, 0.71)).toBe('incomum');
    expect(pickRarityTier(chances, 0.9995)).toBe('lendario');
  });

  it('classifica a qualidade nas seis faixas', () => {
    expect(qualityBandOf(1)).toBe('bruto');
    expect(qualityBandOf(20)).toBe('bruto');
    expect(qualityBandOf(21)).toBe('bom');
    expect(qualityBandOf(60)).toBe('fino');
    expect(qualityBandOf(61)).toBe('excelente');
    expect(qualityBandOf(99)).toBe('primoroso');
    expect(qualityBandOf(100)).toBe('perfeito');
  });

  it('mantém a qualidade entre 1 e 100', () => {
    expect(clampQuality(-4)).toBe(1);
    expect(clampQuality(140)).toBe(100);
    expect(clampQuality(Number.NaN)).toBe(1);
  });

  it('junta pilhas pela média ponderada', () => {
    expect(mergeStackQuality({ quality: 30, quantity: 10 }, { quality: 40, quantity: 5 })).toBe(33);
  });

  it('calcula a qualidade do material nos extremos do GDD', () => {
    expect(materialQuality({ tier: 'ultraRaro', roll: 0, skillRank: 0, toolBonus: 0 })).toBe(60);
    expect(materialQuality({ tier: 'ultraRaro', roll: 1, skillRank: 100, toolBonus: 15 })).toBe(
      100,
    );
    expect(materialQuality({ tier: 'comum', roll: 1, skillRank: 100, toolBonus: 15 })).toBe(60);
  });
});
