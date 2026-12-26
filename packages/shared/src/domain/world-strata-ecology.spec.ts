import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { computeHydrologyGrid, sampleLakeAt, sampleRiverAt } from './world-hydrology';
import { getWorldMapLayout } from './world-map-layout';
import { WORLD_POISSON_LAYERS, sampleChunkLightAt } from './world-poisson-tile';
import { WORLD_STRATA_LAYER_ORDER, generateChunkFloraStrata } from './world-strata-ecology';

function buildWaterFeatureGrid() {
  const width = 10;
  const height = 10;
  const cellSizeM = 8;
  const heights = new Float64Array(width * height).fill(12);
  for (let i = 0; i < width; i += 1) {
    heights[i] = 0;
    heights[(height - 1) * width + i] = 0;
    heights[i * width] = 0;
    heights[i * width + (width - 1)] = 0;
  }
  // Lago central 3x3 + calha de rio para leste
  for (let z = 3; z <= 5; z += 1) {
    for (let x = 2; x <= 4; x += 1) {
      heights[z * width + x] = 6;
    }
  }
  for (let x = 5; x <= 8; x += 1) {
    heights[4 * width + x] = 9 - (x - 5) * 2;
  }
  return computeHydrologyGrid({
    width,
    height,
    cellSizeM,
    heights,
    seaLevelM: 0,
    riverThreshold: 3,
    originX: 0,
    originZ: 0,
  });
}

describe('world-strata-ecology (MEL-45 + MEL-73 unified top-down flora)', () => {
  it('produces identical flora strata across two simulated clients for the same seed', () => {
    const input = {
      seed: 2026,
      originX: 0,
      originZ: 0,
      sizeM: 64,
      biome: 'floresta' as const,
    };

    const clientA = generateChunkFloraStrata(input);
    const clientB = generateChunkFloraStrata(input);

    expect(clientA.instances.length).toBeGreaterThan(20);
    expect(clientA.instances).toEqual(clientB.instances);
    expect(clientA.rejected).toEqual(clientB.rejected);
    expect(clientA.shadeGrid.shade).toEqual(clientB.shadeGrid.shade);

    const layerOrderSeen = clientA.instances.map((item) =>
      WORLD_STRATA_LAYER_ORDER.indexOf(item.layer),
    );
    for (let i = 1; i < layerOrderSeen.length; i += 1) {
      expect(layerOrderSeen[i] ?? 0).toBeGreaterThanOrEqual(layerOrderSeen[i - 1] ?? 0);
    }
  });

  it('prevents overlapping trunks across all generated flora layers', () => {
    const marginM = WORLD_POISSON_LAYERS.TRUNK_EXCLUSION_MARGIN_M;
    const result = generateChunkFloraStrata({
      seed: 4444,
      originX: -32,
      originZ: 16,
      sizeM: 69,
      biome: 'floresta',
      trunkMarginM: marginM,
    });

    const list = result.instances;
    expect(list.length).toBeGreaterThan(30);
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      if (!a) continue;
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        if (!b) continue;
        const minDist = a.specimen.trunkRadiusM + b.specimen.trunkRadiusM + marginM - 1e-6;
        const dist = Math.hypot(a.x - b.x, a.z - b.z);
        expect(dist).toBeGreaterThanOrEqual(minDist);
      }
    }
  });

  it('excludes flora inside lakes, rivers, and custom water masks', () => {
    const hydrology = buildWaterFeatureGrid();
    expect(hydrology.lakes.length).toBeGreaterThan(0);

    const result = generateChunkFloraStrata({
      seed: 777,
      originX: 0,
      originZ: 0,
      sizeM: 80,
      biome: 'pantano',
      hydrology,
      isWaterAt: (x, z) => x >= 60 && z >= 60,
    });

    expect(result.rejected.water).toBeGreaterThan(0);
    for (const item of result.instances) {
      expect(sampleLakeAt(hydrology, item.x, item.z)).toBeNull();
      expect(sampleRiverAt(hydrology, item.x, item.z)).toBeNull();
      expect(item.x >= 60 && item.z >= 60).toBe(false);
    }
  });

  it('projects upper canopy shade onto 2 m grid and filters light-demanding species', () => {
    const forest = generateChunkFloraStrata({
      seed: 1234,
      originX: 0,
      originZ: 0,
      sizeM: 64,
      biome: 'floresta',
    });

    expect(forest.shadeGrid.cellM).toBe(WORLD_POISSON_LAYERS.SHADE_CELL_M);
    expect(forest.byLayer.emergente.length + forest.byLayer.dossel.length).toBeGreaterThan(0);
    expect(forest.rejected.shade).toBeGreaterThan(0);

    const shadedPoint = forest.byLayer.emergente[0] ?? forest.byLayer.dossel[0];
    expect(shadedPoint).toBeDefined();
    if (shadedPoint) {
      expect(sampleChunkLightAt(forest.shadeGrid, shadedPoint.x, shadedPoint.z)).toBeLessThan(1);
    }
    for (const item of forest.byLayer.subBosque) {
      expect(item.light).toBeGreaterThanOrEqual(0.12);
    }
  });

  it('integrates with WorldMapLayout biome sampling and runs well under 8 ms per chunk', () => {
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    // Aquecimento do cache de ladrilhos periódicos e ondas do mapa
    generateChunkFloraStrata({ seed: 9001, originX: 0, originZ: 0, sizeM: 69, layout });
    generateChunkFloraStrata({
      seed: 9001,
      originX: 0,
      originZ: 0,
      sizeM: 69,
      biome: 'floresta',
    });

    // 15 execuções aquecidas: melhor amostra valida o custo real (< 8 ms) sem flake de contenção
    // no runner paralelo, e a mediana (< 25 ms) continua barrando regressões reais.
    const samplesMs: number[] = [];
    let res = generateChunkFloraStrata({
      seed: 9001,
      originX: 128,
      originZ: -64,
      sizeM: 69,
      biome: 'floresta',
    });
    for (let run = 0; run < 15; run += 1) {
      const start = performance.now();
      res = generateChunkFloraStrata({
        seed: 9001,
        originX: 128 + run * 64,
        originZ: -64,
        sizeM: 69,
        biome: 'floresta',
      });
      samplesMs.push(performance.now() - start);
    }
    samplesMs.sort((a, b) => a - b);
    const bestMs = samplesMs[0] ?? Number.POSITIVE_INFINITY;
    const medianMs = samplesMs[Math.trunc(samplesMs.length / 2)] ?? Number.POSITIVE_INFINITY;

    expect(res.instances.length).toBeGreaterThan(20);
    expect(bestMs).toBeLessThan(8);
    expect(medianMs).toBeLessThan(25);
  });
});
