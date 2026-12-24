import { getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import {
  WATER_DEPTH,
  decodeRelief,
  decodeWaterDepth,
  encodeRelief,
  encodeWaterDepth,
  fillWaterDepthGrid,
  waterGridExtentM,
  waterGridNeedsRecenter,
  waterGridOrigin,
} from './world-water-depth.model';

describe('profundidade da água (MEL-72)', () => {
  it('guarda muitos tons no primeiro metro e vai até o mar fundo', () => {
    for (const depth of [-6, -1, 0.2, 1, 5, 40, 300]) {
      expect(decodeWaterDepth(encodeWaterDepth(depth))).toBeCloseTo(depth, 3);
    }
    const firstMeter = encodeWaterDepth(1) - encodeWaterDepth(0);
    const lastMeter = encodeWaterDepth(400) - encodeWaterDepth(399);
    expect(firstMeter).toBeGreaterThan(lastMeter * 20);
    expect(encodeWaterDepth(-100)).toBe(0);
    expect(encodeWaterDepth(9_000)).toBe(1);
  });

  it('prende a grade às células e só refaz quando o jogador sai do miolo', () => {
    const grid = WATER_DEPTH.NEAR;
    const origin = waterGridOrigin(grid, 1_000, -500);
    expect(origin.x % grid.cellM).toBe(0);
    expect(origin.x + waterGridExtentM(grid) / 2).toBeCloseTo(1_000, -1);
    expect(waterGridNeedsRecenter(grid, null, 0, 0)).toBe(true);
    expect(waterGridNeedsRecenter(grid, origin, 1_100, -500)).toBe(false);
    expect(waterGridNeedsRecenter(grid, origin, 1_500, -500)).toBe(true);
  });

  it('amostra o fundo do mapa numa grade de bytes', () => {
    const layout = getWorldMapLayout('atlas');
    const bytes = fillWaterDepthGrid(layout, {
      originX: -200,
      originZ: -200,
      cells: 8,
      cellM: 50,
      waterLevelM: layout.waterLevelM,
    });
    expect(bytes).toHaveLength(64);
    expect(Math.max(...bytes)).toBeLessThanOrEqual(255);
  });

  it('guarda o relevo acima da água na mesma passada, com mais tons embaixo', () => {
    expect(decodeRelief(encodeRelief(800))).toBeCloseTo(800, 6);
    expect(encodeRelief(-20)).toBe(0);
    expect(encodeRelief(WATER_DEPTH.RELIEF_MAX_M * 4)).toBe(1);
    expect(encodeRelief(100)).toBeGreaterThan(100 / WATER_DEPTH.RELIEF_MAX_M);
    const layout = getWorldMapLayout('atlas');
    const relief = new Uint8Array(64);
    const request = { originX: -200, originZ: -200, cells: 8, cellM: 50 };
    const bytes = fillWaterDepthGrid(
      layout,
      { ...request, waterLevelM: layout.waterLevelM },
      relief,
    );
    expect(bytes).toHaveLength(64);
    expect(Math.max(...relief)).toBeGreaterThan(0);
  });
});
