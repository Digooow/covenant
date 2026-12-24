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
import { coherentRuleWeights } from './world-biome-weights';
import { CLIMATE_FIELD, type ClimateSample, latitudeTemperatureC } from './world-climate-field';
import { type ClimateSite, sampleClimateSite } from './world-climate-grid';
import { type PlanarPoint } from './world-hex-grid';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const ALL_BIOMES = Object.keys(BIOME_RULES) as RuleBiome[];
const FLAT: BiomeSiteContext = { slopeDeg: 2, volcanic: false, lowWetland: false };
const TROPICAL: readonly RuleBiome[] = ['selva', 'mangue', 'mataSeca', 'capimAlto'];
const TREED: readonly RuleBiome[] = ['floresta', 'bosque', 'selva', 'araucaria', 'taiga', 'mangue'];

function climate(temperatureC: number, moisture: number, extra: Partial<ClimateSample> = {}) {
  return { latDeg: 0, heightM: 20, seaDistanceM: 2_000, temperatureC, moisture, ...extra };
}

function siteAt(sample: ClimateSite): BiomeSiteContext {
  return {
    slopeDeg: sample.slopeDeg,
    volcanic: false,
    lowWetland: sample.heightM <= 1.5 && sample.moisture >= 0.75,
  };
}

interface GridCell {
  readonly point: PlanarPoint;
  readonly sample: ClimateSite;
  readonly biome: RuleBiome;
  readonly dominant: RuleBiome;
}

function dominantRuleBiome(sample: ClimateSite): RuleBiome {
  let best: RuleBiome = 'campo';
  let bestWeight = -1;
  for (const [biome, weight] of coherentRuleWeights({ site: sample, volcanic: 0 })) {
    if (weight > bestWeight) [best, bestWeight] = [biome, weight];
  }
  return best;
}

/** Pontos de terra numa janela quadrada (por padrão, o planeta inteiro). */
function landGrid(step: number, center = { x: 0, z: 0 }, spanM = period.z): GridCell[] {
  const cells: GridCell[] = [];
  for (let z = center.z - spanM / 2; z < center.z + spanM / 2; z += step) {
    for (let x = center.x - spanM / 2; x < center.x + spanM / 2; x += step) {
      const point = { x, z };
      const sample = sampleClimateSite(layout, point);
      if (sample.heightM < layout.waterLevelM) continue;
      const biome = pickCoherentBiome(sample, siteAt(sample));
      cells.push({ point, sample, biome, dominant: dominantRuleBiome(sample) });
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
    for (let heightM = 0; heightM <= 6_000; heightM += 100) {
      const temperatureC = latitudeTemperatureC(0) - heightM * CLIMATE_FIELD.LAPSE_C_PER_M;
      const pick = pickCoherentBiome(climate(temperatureC, 0.85, { heightM }), FLAT);
      if (order.at(-1) !== pick) order.push(pick);
    }
    expect(order[0]).toBe('selva');
    expect(order).toContain('campoAltitude');
    expect(order.at(-1)).toBe('geleira');
    expect(order.lastIndexOf('selva')).toBe(0);
  });

  it('escolhe um bioma coerente em quase todo o mapa, sem tropical no frio nem mata no gelo', () => {
    const cells = landGrid(period.z / 110);
    const broken = cells.filter(
      ({ sample, biome }) => biomeRuleViolations(biome, sample, siteAt(sample)).length,
    );
    const dominantBroken = cells.filter(
      ({ sample, dominant }) => biomeRuleViolations(dominant, sample, siteAt(sample)).length,
    );
    expect(cells.length).toBeGreaterThan(500);
    expect(broken.length / cells.length).toBeLessThan(0.01);
    expect(dominantBroken.length / cells.length).toBeLessThan(0.03);
    for (const { sample, biome, dominant } of cells) {
      for (const pick of [biome, dominant]) {
        if (sample.temperatureC < 16) expect(TROPICAL).not.toContain(pick);
        if (sample.temperatureC < -8) expect(TREED).not.toContain(pick);
      }
    }
  });

  it('nunca põe vizinhos proibidos lado a lado (deserto e pântano, gelo e mata)', () => {
    const step = 150;
    const cells = [-60_000, -15_000, 30_000, 70_000].flatMap((z) =>
      landGrid(step, { x: z / 2, z }, 18_000),
    );
    const byKey = new Map(cells.map((cell) => [`${cell.point.x}:${cell.point.z}`, cell.dominant]));
    for (const { point, dominant: biome } of cells) {
      const east = byKey.get(`${point.x + step}:${point.z}`);
      const north = byKey.get(`${point.x}:${point.z + step}`);
      if (east) expect(areForbiddenNeighbors(biome, east)).toBe(false);
      if (north) expect(areForbiddenNeighbors(biome, north)).toBe(false);
    }
  });
});

describe('world-biome-rules no planeta de 200 × 200 km (§12)', () => {
  const planet = layout;
  const span = worldPeriod(planet);

  function dominantAt(point: PlanarPoint): { biome: RuleBiome; sample: ClimateSite } {
    const sample = sampleClimateSite(planet, point, 128);
    let biome: RuleBiome = 'campo';
    let best = -1;
    for (const [entry, weight] of coherentRuleWeights({ site: sample, volcanic: 0 })) {
      if (weight > best) [biome, best] = [entry, weight];
    }
    return { biome, sample };
  }

  it('é o mapa do jogo: 200 km de cada lado', () => {
    expect(span.x / 1_000).toBeCloseTo(200, 0);
    expect(span.z / 1_000).toBeCloseTo(200, 0);
  });

  interface RowScan {
    readonly runs: number[];
    readonly land: number;
    readonly broken: number;
  }

  function scanRow(z: number, stepM: number): RowScan {
    const runs: number[] = [];
    let land = 0;
    let broken = 0;
    let previous: RuleBiome | undefined;
    let run = 0;
    const close = (): void => {
      if (run > 0) runs.push(run);
      run = 0;
    };
    for (let x = -span.x / 2; x < span.x / 2; x += stepM) {
      const { biome, sample } = dominantAt({ x, z });
      const isSea = sample.heightM < planet.waterLevelM;
      if (isSea || biome !== previous) close();
      previous = isSea ? undefined : biome;
      if (isSea) continue;
      land += 1;
      run += stepM;
      if (biomeRuleViolations(biome, sample, siteAt(sample)).length) broken += 1;
    }
    close();
    return { runs, land, broken };
  }

  it('faz biomas de muitos quilômetros e continua coerente', () => {
    const scans = [-60_000, -20_000, 15_000, 45_000].map((z) => scanRow(z, 1_000));
    const runs = scans.flatMap((scan) => scan.runs);
    const land = scans.reduce((sum, scan) => sum + scan.land, 0);
    const broken = scans.reduce((sum, scan) => sum + scan.broken, 0);
    const covered = runs.reduce((sum, value) => sum + value, 0);
    const weighted = runs.reduce((sum, value) => sum + value * value, 0) / covered;
    expect(land).toBeGreaterThan(200);
    expect(broken / land).toBeLessThan(0.03);
    expect(weighted).toBeGreaterThan(8_000);
  });
});
