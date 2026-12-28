import { describe, expect, it } from 'vitest';
import {
  GPU_LEVEL_RULES,
  type GpuModelSpec,
  levelIndexFor,
  levelRangeFor,
  levelsByScreenSize,
  pixelsPerMeterAtOne,
  screenSizePx,
} from './gpu-level.model';

const TREE_LEVELS = levelsByScreenSize([
  { slot: 4, triangles: 330 },
  { slot: 1, triangles: 80_000 },
  { slot: 2, triangles: 15_000 },
  { slot: 5, triangles: 20 },
]);

const TREE: GpuModelSpec = {
  levels: TREE_LEVELS,
  shadowSlot: null,
  heightM: 20,
  centerY: 10,
  radius: 12,
  maxDistanceM: Number.POSITIVE_INFINITY,
  minPx: 0,
};

const view = (distanceM: number, more = {}) => ({
  pxPerMeter: 1000,
  distanceM,
  steepness: 0,
  scale: 1,
  roll: 0.5,
  ...more,
});

describe('versão pelo tamanho na tela', () => {
  it('ordena da mais pesada para a mais leve e a última vale sempre', () => {
    expect(TREE_LEVELS.map((level) => level.slot)).toEqual([1, 2, 4, 5]);
    expect(TREE_LEVELS.at(-1)?.minPx).toBe(0);
    const sizes = TREE_LEVELS.map((level) => level.minPx);
    expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
  });

  it('o cartaz só entra quando o tufo tem poucos pixels', () => {
    const [mesh] = levelsByScreenSize([
      { slot: 0, triangles: 3_000 },
      { slot: 1, triangles: 6, maxPx: GPU_LEVEL_RULES.CARD_MAX_PX },
    ]);
    expect(mesh?.minPx).toBe(GPU_LEVEL_RULES.CARD_MAX_PX);
  });

  it('de perto usa a cheia, de longe a leve, e nunca some', () => {
    expect(levelIndexFor(TREE, screenSizePx(TREE, view(10)))).toBe(0);
    expect(levelIndexFor(TREE, screenSizePx(TREE, view(1_000)))).toBe(3);
    expect(levelIndexFor(TREE, 0)).toBe(3);
  });

  it('planta baixa vista de cima conta menos altura', () => {
    const plant = { ...TREE, heightM: 1 };
    const side = screenSizePx(plant, view(10));
    expect(screenSizePx(plant, view(10, { steepness: 1 }))).toBeCloseTo(
      side * GPU_LEVEL_RULES.FROM_ABOVE_SHARE,
    );
    expect(screenSizePx(TREE, view(10, { steepness: 1 }))).toBeCloseTo(
      screenSizePx(TREE, view(10)),
    );
  });

  it('a faixa de um grupo cobre todos os objetos dele', () => {
    const [first, last] = levelRangeFor(TREE, { minScale: 0.5, maxScale: 2 }, 1000, 20, 400);
    for (const distance of [20, 60, 150, 400]) {
      for (const scale of [0.5, 1, 2]) {
        for (const roll of [0, 1]) {
          const index = levelIndexFor(TREE, screenSizePx(TREE, view(distance, { scale, roll })));
          expect(index).toBeGreaterThanOrEqual(first);
          expect(index).toBeLessThanOrEqual(last);
        }
      }
    }
  });

  it('pixels por metro seguem a altura da tela e a abertura da câmera', () => {
    expect(pixelsPerMeterAtOne(1000, Math.PI / 2)).toBeCloseTo(500);
  });
});
