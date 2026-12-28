import { Plane } from '@babylonjs/core/Maths/math.plane';
import { describe, expect, it } from 'vitest';
import type { GpuModelSpec } from './gpu-level.model';
import type { GpuPage } from './gpu-page.store';
import { markWantedSlots } from './gpu-visible-slots.util';

const page = (centerX: number, models: readonly number[]): GpuPage => ({
  start: 0,
  count: 1,
  centerX,
  centerY: 0,
  centerZ: 0,
  radius: 10,
  models,
});

const model = (slots: readonly number[], more: Partial<GpuModelSpec> = {}): GpuModelSpec => ({
  levels: slots.map((slot, index) => ({ slot, minPx: index === slots.length - 1 ? 0 : 100 })),
  shadowSlot: null,
  heightM: 10,
  centerY: 5,
  radius: 6,
  maxDistanceM: Number.POSITIVE_INFINITY,
  minPx: 0,
  ...more,
});

/** Só aparece o que está em x > 0. */
const VIEW = {
  planes: [new Plane(1, 0, 0, 0)],
  eyeX: 0,
  eyeY: 2,
  eyeZ: 0,
  pxPerMeter: 1000,
};
const SPAN = { minScale: 1, maxScale: 1 };

function wantedOf(models: readonly GpuModelSpec[], pages: readonly GpuPage[]): number[] {
  const wanted = new Uint8Array(6).fill(1);
  markWantedSlots(wanted, models, pages, new Map(models.map((_, i) => [i, SPAN])), VIEW);
  return [...wanted];
}

describe('markWantedSlots', () => {
  it('perto pede a malha cheia, longe só a leve', () => {
    expect(wantedOf([model([0, 1])], [page(20, [0])])).toEqual([1, 0, 0, 0, 0, 0]);
    expect(wantedOf([model([0, 1])], [page(3_000, [0])])).toEqual([0, 1, 0, 0, 0, 0]);
    expect(wantedOf([model([0, 1])], [page(20, [0]), page(3_000, [0])]).slice(0, 2)).toEqual([
      1, 1,
    ]);
  });

  it('fora da tela não pede nada, menos a sombra', () => {
    expect(wantedOf([model([0, 1], { shadowSlot: 2 })], [page(-500, [0])])).toEqual([
      0, 0, 1, 0, 0, 0,
    ]);
  });

  it('o miúdo além do alcance dele fica de fora', () => {
    expect(wantedOf([model([0, 1], { maxDistanceM: 300 })], [page(3_000, [0])])).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
  });
});
