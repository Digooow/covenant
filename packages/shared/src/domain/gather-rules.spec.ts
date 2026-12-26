import { describe, expect, it } from 'vitest';
import {
  GATHER_RESPAWN_MS,
  GATHER_RULES,
  REGIONAL_RARITY_CAPS,
  canToolGatherTier,
  enforceRegionalRarityCaps,
  formatGatherNodeId,
  gatherChunkForPosition,
  gatherDurationSec,
  gatherNodeCoordsFromId,
  gatherNodesInChunk,
  gatherQuantity,
  gatherRegionKey,
  gatherRespawnMs,
  gatherStaminaCost,
  gatherXpGain,
  isWithinGatherRange,
  pickRarityTier,
  rarityChances,
} from './gather-rules';
import { getItemDef } from './item-catalog';
import { ROLLABLE_RARITY_TIERS, type RarityTier } from './item-rarity';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { worldSpawnSite } from './world-terrain-field';

const LAYOUT = getWorldMapLayout('atlas');

const ENCODER = new TextEncoder();

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function hmacUnits(secret: string, nodeId: string, count: number): Promise<Float64Array> {
  const key = await importHmacKey(secret);
  const signatures = await Promise.all(
    Array.from({ length: count }, (_, epoch) =>
      globalThis.crypto.subtle.sign(
        'HMAC',
        key,
        ENCODER.encode(`gather-rarity-v1:${nodeId}:${epoch}`),
      ),
    ),
  );
  const out = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const signature = signatures[i];
    if (!signature) throw new Error(`Missing HMAC signature at index ${i}`);
    out[i] = new DataView(signature).getUint32(0, false) / 0x1_0000_0000;
  }
  return out;
}

describe('gather-rules: fórmulas do GDD', () => {
  it('calcula duração, stamina e XP nos exemplos e extremos', () => {
    expect(gatherDurationSec(5, 0, 25)).toBeCloseTo(6.25, 6);
    expect(gatherDurationSec(5, 100, 25)).toBeCloseTo(2.5, 6);
    expect(gatherDurationSec(20, 70, 70)).toBe(20);
    expect(gatherDurationSec(10, 0, 200)).toBe(20);

    expect(gatherStaminaCost(10, 2)).toBe(15);
    expect(gatherStaminaCost(12, 4)).toBe(24);
    expect(gatherStaminaCost(2, 0)).toBe(2);

    expect(gatherXpGain(2, 0, 25)).toBe(45);
    expect(gatherXpGain(2, 100, 25)).toBe(6);
    expect(gatherXpGain(4, 70, 70)).toBe(50);
  });

  it('calcula quantidade com piso 1 e escala linear de 1% por posto', () => {
    expect(gatherQuantity(1, 0)).toBe(1);
    expect(gatherQuantity(0, 100)).toBe(1);
    expect(gatherQuantity(2, 50)).toBe(3);
    expect(gatherQuantity(3, 100)).toBe(6);
  });

  it('mantém tempos de respawn configurados e interpola com segurança', () => {
    expect(GATHER_RESPAWN_MS.comum).toEqual({ min: 120_000, max: 300_000 });
    expect(GATHER_RESPAWN_MS.incomum).toEqual({ min: 300_000, max: 600_000 });
    expect(GATHER_RESPAWN_MS.raro).toEqual({ min: 900_000, max: 1_800_000 });
    expect(GATHER_RESPAWN_MS.ultraRaro).toEqual({
      min: 3_600_000,
      max: 10_800_000,
    });
    expect(GATHER_RESPAWN_MS.lendario).toEqual({
      min: 43_200_000,
      max: 86_400_000,
    });
    expect(GATHER_RESPAWN_MS.unico).toEqual({
      min: 604_800_000,
      max: 604_800_000,
    });
    expect(gatherRespawnMs('comum', -1)).toBe(120_000);
    expect(gatherRespawnMs('comum', 0.5)).toBe(210_000);
    expect(gatherRespawnMs('comum', 2)).toBe(300_000);
  });

  it('valida ferramenta mínima por raridade', () => {
    expect(canToolGatherTier(null, 'comum')).toBe(true);
    expect(canToolGatherTier(null, 'incomum')).toBe(false);
    expect(canToolGatherTier('pedra', 'incomum')).toBe(true);
    expect(canToolGatherTier('bronze', 'raro')).toBe(false);
    expect(canToolGatherTier('ferro', 'raro')).toBe(true);
    expect(canToolGatherTier('ferro', 'ultraRaro')).toBe(false);
    expect(canToolGatherTier('aco', 'ultraRaro')).toBe(true);
    expect(canToolGatherTier('aco', 'lendario')).toBe(false);
    expect(canToolGatherTier('obraPrima', 'lendario')).toBe(true);
  });
});

describe('gather-rules: alcance, chunks e nós determinísticos', () => {
  it('valida alcance <= 2.5m inclusive através da costura do mapa toroidal', () => {
    const period = worldPeriod(LAYOUT);
    const halfX = period.x / 2;
    expect(isWithinGatherRange(LAYOUT, { x: 0, z: 0 }, { x: GATHER_RULES.REACH_M, z: 0 })).toBe(
      true,
    );
    expect(isWithinGatherRange(LAYOUT, { x: 0, z: 0 }, { x: 5, z: 0 })).toBe(false);
    expect(isWithinGatherRange(LAYOUT, { x: halfX - 1, z: 0 }, { x: -halfX + 1, z: 0 })).toBe(true);
    expect(isWithinGatherRange(LAYOUT, { x: halfX - 2, z: 0 }, { x: -halfX + 2, z: 0 })).toBe(
      false,
    );
  });

  it('calcula chave de região 1km×1km e faz parse estrito de nodeId', () => {
    expect(gatherRegionKey(0, 0)).toBe('0:0');
    expect(gatherRegionKey(999, 1_000)).toBe('0:1');
    expect(gatherRegionKey(-1, -1_001)).toBe('-1:-2');

    const id = formatGatherNodeId(-3, 12, 2);
    expect(id).toBe('g:-3:12:2');
    expect(gatherNodeCoordsFromId(id)).toEqual({ cx: -3, cz: 12, slot: 2 });
    expect(gatherNodeCoordsFromId('g:0:0:99')).toBeNull();
    expect(gatherNodeCoordsFromId('bad-id')).toBeNull();
  });

  it('gera nós determinísticos com itens válidos do catálogo no chunk do spawn', () => {
    const spawn = worldSpawnSite(LAYOUT).center;
    const chunk = gatherChunkForPosition(spawn.x, spawn.z);
    const first = gatherNodesInChunk(LAYOUT, chunk.cx, chunk.cz);
    const second = gatherNodesInChunk(LAYOUT, chunk.cx, chunk.cz);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(0);
    for (const node of first) {
      expect(getItemDef(node.itemId)).toBeDefined();
      expect(node.skillId).toBe(node.kind);
      expect(node.position.y).toBeGreaterThanOrEqual(LAYOUT.waterLevelM);
      expect(node.regionKey).toBe(gatherRegionKey(node.position.x, node.position.z));
    }
  });
});

describe('gather-rules: tetos regionais e distribuição estatística', () => {
  it('impõe tetos de 1 lendário e 3 ultraRaros por região com cascata para raro', () => {
    expect(REGIONAL_RARITY_CAPS).toEqual({ lendario: 1, ultraRaro: 3 });
    const entries: Array<{ regionKey: string; tier: RarityTier }> = [
      { regionKey: '0:0', tier: 'lendario' },
      { regionKey: '0:0', tier: 'ultraRaro' },
      { regionKey: '0:0', tier: 'ultraRaro' },
      { regionKey: '0:0', tier: 'ultraRaro' },
      { regionKey: '0:0', tier: 'lendario' },
      { regionKey: '0:0', tier: 'ultraRaro' },
      { regionKey: '1:0', tier: 'lendario' },
    ];
    const capped = enforceRegionalRarityCaps(entries);
    expect(capped.map((entry) => entry.tier)).toEqual([
      'lendario',
      'ultraRaro',
      'ultraRaro',
      'ultraRaro',
      'raro',
      'raro',
      'lendario',
    ]);
  });

  it('distribuição estatística de 20.000 sorteios HMAC segue as chances base', async () => {
    const samples = 20_000;
    const chances = rarityChances({ danger: 0, oldGrowth: 0, affinity: 1 });
    const counts: Record<string, number> = Object.fromEntries(
      ROLLABLE_RARITY_TIERS.map((tier) => [tier, 0]),
    );
    const rolls = await hmacUnits('mel-48-test-secret', 'g:0:0:0', samples);
    for (let epoch = 0; epoch < samples; epoch += 1) {
      const tier = pickRarityTier(chances, rolls[epoch] ?? 0);
      counts[tier] = (counts[tier] ?? 0) + 1;
    }

    const tolerances: Record<string, number> = {
      comum: 0.015,
      incomum: 0.015,
      raro: 0.008,
      ultraRaro: 0.004,
      lendario: 0.0015,
    };
    for (const tier of ROLLABLE_RARITY_TIERS) {
      const observed = (counts[tier] ?? 0) / samples;
      expect(Math.abs(observed - chances[tier])).toBeLessThanOrEqual(tolerances[tier] ?? 0.01);
    }
  });
});
