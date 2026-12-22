import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { WORLD_BIOMES } from './world-biome-field';
import {
  BIOME_RULES,
  type BiomeSiteContext,
  FORBIDDEN_NEIGHBORS,
  PLANNED_BIOMES,
  type RuleBiome,
  areForbiddenNeighbors,
  biomeRuleViolations,
  pickCoherentBiome,
} from './world-biome-rules';
import {
  type ClimateSample,
  latitudeTemperatureC,
  sampleWorldClimate,
} from './world-climate-field';
import { type PlanarPoint } from './world-hex-grid';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight } from './world-terrain-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const ALL_BIOMES = Object.keys(BIOME_RULES) as RuleBiome[];
const FLAT: BiomeSiteContext = { slopeDeg: 2, volcanic: false, lowWetland: false };
const TROPICAL: readonly RuleBiome[] = ['selva', 'mangue', 'mataSeca', 'capimAlto'];
const TREED: readonly RuleBiome[] = ['floresta', 'bosque', 'selva', 'araucaria', 'taiga', 'mangue'];
const SLOPE_PROBE_M = 3;

function climate(temperatureC: number, moisture: number, extra: Partial<ClimateSample> = {}) {
  return { latDeg: 0, heightM: 20, seaDistanceM: 2_000, temperatureC, moisture, ...extra };
}

function siteAt(point: PlanarPoint, sample: ClimateSample): BiomeSiteContext {
  const dx =
    sampleNaturalHeight(layout, { x: point.x + SLOPE_PROBE_M, z: point.z }) -
    sampleNaturalHeight(layout, { x: point.x - SLOPE_PROBE_M, z: point.z });
  const dz =
    sampleNaturalHeight(layout, { x: point.x, z: point.z + SLOPE_PROBE_M }) -
    sampleNaturalHeight(layout, { x: point.x, z: point.z - SLOPE_PROBE_M });
  const slopeDeg = (Math.atan(Math.hypot(dx, dz) / (2 * SLOPE_PROBE_M)) * 180) / Math.PI;
  return {
    slopeDeg,
    volcanic: false,
    lowWetland: sample.heightM <= 1.5 && sample.moisture >= 0.75,
  };
}

function landGrid(step: number): { point: PlanarPoint; biome: RuleBiome; sample: ClimateSample }[] {
  const cells: { point: PlanarPoint; biome: RuleBiome; sample: ClimateSample }[] = [];
  for (let z = -period.z / 2; z < period.z / 2; z += step) {
    for (let x = -period.x / 2; x < period.x / 2; x += step) {
      const point = { x, z };
      const sample = sampleWorldClimate(layout, point);
      if (sample.heightM < layout.waterLevelM) continue;
      cells.push({ point, sample, biome: pickCoherentBiome(sample, siteAt(point, sample)) });
    }
  }
  return cells;
}

describe('world-biome-rules (coerência entre bioma, relevo, clima e mar)', () => {
  it('tem faixas válidas e substitutos que o cliente já desenha', () => {
    expect(ALL_BIOMES).toHaveLength(WORLD_BIOMES.length + PLANNED_BIOMES.length);
    for (const biome of ALL_BIOMES) {
      const rule = BIOME_RULES[biome];
      expect(rule.temperatureC[0]).toBeLessThan(rule.temperatureC[1]);
      expect(rule.moisture[0]).toBeLessThan(rule.moisture[1]);
      expect(WORLD_BIOMES).toContain(rule.standIn);
    }
    for (const [left, right] of FORBIDDEN_NEIGHBORS) {
      expect(areForbiddenNeighbors(right, left)).toBe(true);
    }
  });

  it('recusa os casos que a Terra não tem', () => {
    expect(biomeRuleViolations('selva', climate(-5, 0.9), FLAT)).toContain('temperatura');
    expect(biomeRuleViolations('deserto', climate(25, 0.8), FLAT)).toContain('umidade');
    expect(biomeRuleViolations('pantano', climate(20, 0.9), { ...FLAT, slopeDeg: 10 })).toEqual(
      expect.arrayContaining(['inclinacao', 'exigencia']),
    );
    expect(biomeRuleViolations('mangue', climate(5, 0.8, { seaDistanceM: 10 }), FLAT)).toContain(
      'temperatura',
    );
    expect(biomeRuleViolations('praia', climate(20, 0.5), FLAT)).toContain('mar');
    expect(biomeRuleViolations('vulcanico', climate(20, 0.5), FLAT)).toContain('exigencia');
    expect(pickCoherentBiome(climate(-25, 0.6), FLAT)).toBe('geleira');
    expect(pickCoherentBiome(climate(18, 0.5), { ...FLAT, volcanic: true })).toBe('vulcanico');
    expect(pickCoherentBiome(climate(26, 0.1), FLAT)).toBe('deserto');
    expect(pickCoherentBiome(climate(26, 0.9), FLAT)).toBe('selva');
  });

  it('sobe uma serra equatorial na ordem selva, mata fria, campo de altitude e gelo', () => {
    const order: RuleBiome[] = [];
    for (let heightM = 0; heightM <= 2_400; heightM += 100) {
      const temperatureC = latitudeTemperatureC(0) - heightM * 0.02;
      const pick = pickCoherentBiome(climate(temperatureC, 0.85, { heightM }), FLAT);
      if (order.at(-1) !== pick) order.push(pick);
    }
    expect(order[0]).toBe('selva');
    expect(order).toContain('campoAltitude');
    expect(order.at(-1)).toBe('geleira');
    expect(order.lastIndexOf('selva')).toBe(0);
  });

  it('escolhe um bioma coerente em quase todo o mapa, sem tropical no frio nem mata no gelo', () => {
    const cells = landGrid(160);
    const broken = cells.filter(
      ({ point, sample, biome }) =>
        biomeRuleViolations(biome, sample, siteAt(point, sample)).length,
    );
    expect(cells.length).toBeGreaterThan(500);
    expect(broken.length / cells.length).toBeLessThan(0.01);
    for (const { sample, biome } of cells) {
      if (sample.temperatureC < 16) expect(TROPICAL).not.toContain(biome);
      if (sample.temperatureC < -8) expect(TREED).not.toContain(biome);
    }
  });

  it('nunca põe vizinhos proibidos lado a lado (deserto e pântano, gelo e mata)', () => {
    const step = 120;
    const cells = landGrid(step);
    const byKey = new Map(cells.map((cell) => [`${cell.point.x}:${cell.point.z}`, cell.biome]));
    for (const { point, biome } of cells) {
      const east = byKey.get(`${point.x + step}:${point.z}`);
      const north = byKey.get(`${point.x}:${point.z + step}`);
      if (east) expect(areForbiddenNeighbors(biome, east)).toBe(false);
      if (north) expect(areForbiddenNeighbors(biome, north)).toBe(false);
    }
  });
});
