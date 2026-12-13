import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import {
  FAR_TERRAIN_RULES,
  type FarTerrainLevel,
  WORLD_VIEW_PROFILES,
  buildFarTerrainTile,
  farTileKeyAt,
  withBorderSkirts,
  worldViewDistances,
} from './world-far-terrain.model';
import { chunkOrigin } from './world-terrain-surface.model';
import { buildTerrainSurface } from './world-terrain-heightfield.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const LEVEL: FarTerrainLevel = { tileChunks: 4, cells: 16, radiusTiles: 2 };
const TILE = { cx: 3, cz: 2 };
const NOTHING_COVERED = () => false;
const QUAD_INDICES = 6;

function faceNormals(positions: ArrayLike<number>, indices: ArrayLike<number>): number[] {
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  return normals;
}

describe('World far terrain model', () => {
  it('sees farther on stronger devices and keeps fog and sky inside the camera range', () => {
    const lite = worldViewDistances(layout, WORLD_VIEW_PROFILES.lite);
    const balanced = worldViewDistances(layout, WORLD_VIEW_PROFILES.balanced);
    const ultra = worldViewDistances(layout, WORLD_VIEW_PROFILES.ultra);
    expect(lite.reachM).toBeGreaterThan(400);
    expect(balanced.reachM).toBeGreaterThan(lite.reachM);
    expect(ultra.reachM).toBeGreaterThan(balanced.reachM);
    for (const view of [lite, balanced, ultra]) {
      expect(view.fogStartM).toBeLessThan(view.fogEndM);
      expect(view.fogEndM).toBeLessThan(view.skyDomeDiameterM / 2);
      expect(view.skyDomeDiameterM / 2).toBeLessThan(view.cameraMaxZ);
    }
  });

  it('maps chunks to the tile that contains them, also below zero', () => {
    expect(farTileKeyAt(LEVEL, { cx: 7, cz: 0 })).toEqual({ cx: 1, cz: 0 });
    expect(farTileKeyAt(LEVEL, { cx: -1, cz: -4 })).toEqual({ cx: -1, cz: -1 });
  });

  it('builds a full coarse tile on the real surface, skirted on its border', () => {
    const surface = buildFarTerrainTile(layout, LEVEL, TILE, NOTHING_COVERED);
    const quads = LEVEL.cells * LEVEL.cells + 4 * LEVEL.cells;
    expect(surface?.indices).toHaveLength(quads * QUAD_INDICES);
    const origin = chunkOrigin(layout, { cx: TILE.cx * LEVEL.tileChunks, cz: TILE.cz * 4 });
    expect(surface?.positions[0]).toBeCloseTo(origin.x, 4);
    expect(surface?.positions[1]).toBeCloseTo(sampleSurfaceHeight(layout, origin), 4);
    expect(surface?.splat).toHaveLength(3);
  });

  it('cuts holes where the detailed chunks already are', () => {
    const near = new Set(['12:8', '13:8']);
    const covered = (cx: number, cz: number) => near.has(`${cx}:${cz}`);
    const full = buildFarTerrainTile(layout, LEVEL, TILE, NOTHING_COVERED);
    const holed = buildFarTerrainTile(layout, LEVEL, TILE, covered);
    const cellsPerChunk = LEVEL.cells / LEVEL.tileChunks;
    const removed = near.size * cellsPerChunk * cellsPerChunk;
    const expectedQuads = (full?.indices.length ?? 0) / QUAD_INDICES - removed;
    expect((holed?.indices.length ?? 0) / QUAD_INDICES).toBe(expectedQuads);
    expect(buildFarTerrainTile(layout, LEVEL, TILE, () => true)).toBeNull();
  });

  it('faces the ground up and the skirts outwards', () => {
    const surface = buildFarTerrainTile(layout, LEVEL, TILE, NOTHING_COVERED);
    const normals = faceNormals(surface?.positions ?? [], surface?.indices ?? []);
    const gridVertices = (LEVEL.cells + 1) ** 2;
    const centre = Math.floor(gridVertices / 2) * 3;
    expect(normals[centre + 1]).toBeGreaterThan(0.5);
    const firstSkirtLow = gridVertices * 3;
    expect(normals[firstSkirtLow + 2]).toBeLessThan(-0.5);
  });

  it('adds downward skirts around a detailed chunk without touching its grid', () => {
    const base = buildTerrainSurface(layout, { cx: 5, cz: 5 });
    const skirted = withBorderSkirts(base, 44, 38);
    const added = 2 * (44 + 38);
    expect(skirted.indices).toHaveLength(base.indices.length + added * QUAD_INDICES);
    expect(skirted.positions.slice(0, base.positions.length)).toEqual(base.positions);
    const lowY = skirted.positions[base.positions.length + 1] ?? 0;
    expect(lowY).toBeCloseTo((base.positions[4] ?? 0) - FAR_TERRAIN_RULES.SKIRT_DEPTH_M, 6);
    expect(skirted.splat[0]).toHaveLength((skirted.positions.length / 3) * 4);
  });
});
