import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import type { GrassRingName } from './world-gen.protocol';
import {
  type GrassFieldState,
  dropGrassTile,
  flushDirtySectors,
  storeGrassTile,
} from './world-grass-field.state';
import type { GrassRing } from './world-grass-rings.view';
import type { TileScatter } from './world-grass-scatter.model';

const SCATTER = {} as TileScatter;

function ring(name: GrassRingName, ringIndex: number): GrassRing {
  return { name, ringIndex } as unknown as GrassRing;
}

function fakeMesh(): Mesh {
  return { dispose: vi.fn() } as unknown as Mesh;
}

function createState(rings: readonly GrassRing[] = [ring('near', 0)]): GrassFieldState {
  return {
    scene: {} as Scene,
    layout: getWorldMapLayout(DEFAULT_WORLD_MAP_ID),
    tier: 'balanced',
    rings,
    tiles: new Map(),
    sectorTiles: new Map(),
    nearTiles: new Set(),
    sectorMeshes: new Map(),
    sectorRings: new Map(),
    nearFlowerMeshes: new Map(),
    dirtySectors: new Set(),
    pending: new Map(),
    ready: [],
    nearFlowersDirty: false,
    dirtyFlowerQuadrants: new Set(),
    lastScanX: 0,
    lastScanZ: 0,
    cachedWanted: [],
    cachedWantedKeys: new Set(),
  };
}

describe('Grass field state', () => {
  it('groups near tiles in sectors of four and far tiles in sectors of two', () => {
    const state = createState();

    storeGrassTile(state, ring('near', 0), 'n', { tx: 5, tz: -1 }, SCATTER);
    storeGrassTile(state, ring('far', 1), 'f', { tx: 5, tz: -1 }, SCATTER);

    expect(state.tiles.get('n')?.sectorKey).toBe('near:1,-1');
    expect(state.tiles.get('f')?.sectorKey).toBe('far:2,-1');
    expect([...state.dirtySectors]).toEqual(['near:1,-1', 'far:2,-1']);
  });

  it('marks near flowers dirty only for tiles of the near ring', () => {
    const state = createState();

    storeGrassTile(state, ring('far', 1), 'f', { tx: 0, tz: 0 }, SCATTER);
    expect(state.nearFlowersDirty).toBe(false);
    expect(state.nearTiles.size).toBe(0);

    storeGrassTile(state, ring('near', 0), 'n', { tx: 0, tz: 0 }, SCATTER);
    expect(state.nearFlowersDirty).toBe(true);
    expect(state.nearTiles.size).toBe(1);
  });

  it('moves a tile stored again under the same key to its new sector', () => {
    const state = createState();
    storeGrassTile(state, ring('near', 0), 'k', { tx: 0, tz: 0 }, SCATTER);

    storeGrassTile(state, ring('near', 0), 'k', { tx: 9, tz: 0 }, SCATTER);

    expect(state.tiles.size).toBe(1);
    expect(state.sectorTiles.get('near:0,0')?.size).toBe(0);
    expect(state.sectorTiles.get('near:2,0')?.size).toBe(1);
    expect(state.nearTiles.size).toBe(1);
  });

  it('drops a tile, forgets an empty sector and ignores unknown keys', () => {
    const state = createState();
    storeGrassTile(state, ring('near', 0), 'k', { tx: 0, tz: 0 }, SCATTER);
    state.dirtySectors.clear();
    state.nearFlowersDirty = false;

    dropGrassTile(state, 'desconhecido');
    expect(state.dirtySectors.size).toBe(0);

    dropGrassTile(state, 'k');
    expect(state.tiles.size).toBe(0);
    expect(state.sectorTiles.has('near:0,0')).toBe(false);
    expect(state.nearTiles.size).toBe(0);
    expect(state.nearFlowersDirty).toBe(true);
    expect([...state.dirtySectors]).toEqual(['near:0,0']);
  });

  it('disposes the meshes of a sector left without tiles', () => {
    const state = createState();
    const mesh = fakeMesh();
    state.sectorMeshes.set('far:0,0', new Map([['grass', mesh]]));
    state.sectorRings.set('far:0,0', ring('far', 1));
    state.dirtySectors.add('far:0,0');

    flushDirtySectors(state, 4);

    expect(mesh.dispose).toHaveBeenCalledTimes(1);
    expect(state.sectorMeshes.has('far:0,0')).toBe(false);
    expect(state.sectorRings.has('far:0,0')).toBe(false);
    expect(state.dirtySectors.size).toBe(0);
  });

  it('flushes at most the given number of dirty sectors per call', () => {
    const state = createState();
    for (const key of ['far:0,0', 'far:1,0', 'far:2,0']) state.dirtySectors.add(key);

    flushDirtySectors(state, 2);
    expect([...state.dirtySectors]).toEqual(['far:2,0']);

    flushDirtySectors(state, 2);
    expect(state.dirtySectors.size).toBe(0);
  });

  it('waits for a quiet frame before rebuilding the near flowers', () => {
    const state = createState();
    state.nearFlowersDirty = true;
    state.dirtySectors.add('far:0,0');

    flushDirtySectors(state, 1);

    expect(state.nearFlowersDirty).toBe(true);
  });
  it('tracks the flower quadrant of each near tile that comes or goes', () => {
    const state = createState();

    storeGrassTile(state, ring('near', 0), 'a', { tx: 1, tz: 1 }, SCATTER);
    storeGrassTile(state, ring('near', 0), 'b', { tx: 7, tz: -1 }, SCATTER);
    storeGrassTile(state, ring('far', 1), 'f', { tx: 20, tz: 20 }, SCATTER);
    expect([...state.dirtyFlowerQuadrants]).toEqual(['0,0', '1,-1']);

    state.dirtyFlowerQuadrants.clear();
    dropGrassTile(state, 'b');
    expect([...state.dirtyFlowerQuadrants]).toEqual(['1,-1']);
  });

  it('stops flushing sectors once the frame budget is spent, but always flushes one', () => {
    const state = createState();
    for (const key of ['far:0,0', 'far:1,0', 'far:2,0']) state.dirtySectors.add(key);
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValueOnce(0).mockReturnValue(10);

    flushDirtySectors(state, 4, 3);

    expect([...state.dirtySectors]).toEqual(['far:1,0', 'far:2,0']);
    now.mockRestore();
  });
});
