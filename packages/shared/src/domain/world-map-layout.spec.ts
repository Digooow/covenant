import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  getWorldMapLayout,
  nearestImage,
  worldPeriod,
  wrapCoordinate,
  wrapPosition,
  wrappedPlanarDelta,
} from './world-map-layout';
import { resolveAuthoritativeMove } from './world-movement-rules';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const STARTING_LAP_M = 200_000;
const LAP_TOLERANCE_M = 50;

describe('world-map-layout (mundo sem borda)', () => {
  it('falls back to the default world for unknown map ids', () => {
    expect(
      getWorldMapLayout('mapa-inexistente' as unknown as Parameters<typeof getWorldMapLayout>[0]),
    ).toBe(layout);
    expect(layout.displayName).toBe('Terras de Porto Alvor');
  });

  it('starts with a lap close to 200 km in both directions (planeta escolhido em 23/12)', () => {
    expect(Math.abs(period.x - STARTING_LAP_M)).toBeLessThan(LAP_TOLERANCE_M);
    expect(Math.abs(period.z - STARTING_LAP_M)).toBeLessThan(LAP_TOLERANCE_M);
    expect(layout.rows % 2).toBe(0);
    expect(layout.columns % layout.chunkHexes).toBe(0);
    expect(layout.rows % layout.chunkHexes).toBe(0);
  });

  it('wraps coordinates around instead of clamping them', () => {
    expect(wrapCoordinate(period.x / 2 + 3, period.x)).toBeCloseTo(-period.x / 2 + 3, 6);
    expect(wrapCoordinate(-period.x / 2 - 3, period.x)).toBeCloseTo(period.x / 2 - 3, 6);
    expect(wrapCoordinate(12, period.x)).toBeCloseTo(12, 6);
    const wrapped = wrapPosition(layout, { x: period.x * 2 + 5, y: 1, z: -period.z - 7 });
    expect(wrapped.x).toBeCloseTo(5, 6);
    expect(wrapped.y).toBe(1);
    expect(wrapped.z).toBeCloseTo(-7, 6);
  });

  it('measures the shortest distance across the seam', () => {
    const east = { x: period.x / 2 - 1, z: 0 };
    const west = { x: -period.x / 2 + 1, z: 0 };
    expect(wrappedPlanarDelta(layout, east, west).x).toBeCloseTo(2, 6);
    const image = nearestImage(layout, { x: period.x * 3, z: 0 }, { x: 4, y: 2, z: 0 });
    expect(image.x).toBeCloseTo(period.x * 3 + 4, 6);
  });

  it('accepts a step that crosses the seam and returns a wrapped position', () => {
    const edge = period.x / 2 - 0.1;
    const anchor = { seq: 1, position: { x: edge, y: 0, z: 0 }, serverTimeMs: 0 };
    const verdict = resolveAuthoritativeMove(
      anchor,
      { seq: 2, position: { x: edge + 0.3, y: 0, z: 0 } },
      100,
      layout,
    );
    expect(verdict.kind).toBe('accepted');
    const position = verdict.kind === 'accepted' ? verdict.position : anchor.position;
    expect(position.x).toBeCloseTo(-period.x / 2 + 0.2, 6);
  });

  it('caps a teleport across the seam to the allowed travel', () => {
    const anchor = { seq: 1, position: { x: 0, y: 0, z: 0 }, serverTimeMs: 0 };
    const verdict = resolveAuthoritativeMove(
      anchor,
      { seq: 2, position: { x: 400, y: 0, z: 0 } },
      100,
      layout,
    );
    expect(verdict.kind).toBe('corrected');
  });
});
