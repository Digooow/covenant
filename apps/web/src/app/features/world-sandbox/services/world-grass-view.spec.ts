import { describe, expect, it } from 'vitest';
import type { GrassFieldState } from './world-grass-field.state';
import { grassReadinessInView } from './world-grass-view';
import { createViewWedge } from './world-view-wedge.model';

const TILE_M = 8;
const ring = { name: 'near', profile: { radiusM: 64, grid: { tileM: TILE_M } } };

function entry(tx: number, tz: number) {
  const distance = Math.hypot((tx + 0.5) * TILE_M, (tz + 0.5) * TILE_M);
  return { key: `near:${tx},${tz}`, tile: { tx, tz }, distance };
}

function fakeState(stored: readonly string[], dirty: readonly string[] = []) {
  const entries = [entry(0, 3), entry(0, -4), entry(0, 7)];
  const tiles = new Map(stored.map((key) => [key, { sectorKey: `s:${key}` }]));
  return {
    cachedWanted: [{ ring, entries }],
    tiles,
    dirtySectors: new Set(dirty.map((key) => `s:${key}`)),
  } as unknown as GrassFieldState;
}

describe('grass readiness in view', () => {
  const view = createViewWedge({
    position: { x: 4, z: 4 },
    forward: { x: 0, y: 0, z: 1 },
    fovRad: 1,
    aspect: 1,
  });

  it('counts only visible tiles away from the fading ring edge', () => {
    expect(grassReadinessInView(fakeState([]), view)).toEqual({ done: 0, total: 1 });
    expect(grassReadinessInView(fakeState(['near:0,3']), view)).toEqual({ done: 1, total: 1 });
  });

  it('waits for the sector of a stored tile to be rebuilt before calling it drawn', () => {
    const state = fakeState(['near:0,3'], ['near:0,3']);
    expect(grassReadinessInView(state, view)).toEqual({ done: 0, total: 1 });
  });

  it('keeps a tile already drawn as ready while its sector waits to be rebuilt for a neighbour', () => {
    const state = fakeState(['near:0,3'], ['near:0,3']);
    const stored = state.tiles.get('near:0,3');
    if (!stored) throw new Error('expected the stored tile');
    stored.drawn = true;
    expect(grassReadinessInView(state, view)).toEqual({ done: 1, total: 1 });
  });
});
