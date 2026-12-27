import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import { buildFarTerrainTile, farTileKeyAt, withBorderSkirts } from './world-far-terrain.model';
import { FAR_TERRAIN_RULES, type FarTerrainLevel } from './world-view-profile.model';
import { chunkOrigin } from './world-terrain-surface.model';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';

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
    const base = buildTerrainSurfaceWithHeightField(layout, { cx: 5, cz: 5 }).surface;
    const skirted = withBorderSkirts(base, 44, 38);
    const added = 2 * (44 + 38);
    expect(skirted.indices).toHaveLength(base.indices.length + added * QUAD_INDICES);
    expect(skirted.positions.slice(0, base.positions.length)).toEqual(base.positions);
    const lowY = skirted.positions[base.positions.length + 1] ?? 0;
    expect(lowY).toBeCloseTo((base.positions[4] ?? 0) - FAR_TERRAIN_RULES.SKIRT_DEPTH_M, 4);
    expect(skirted.splat[0]).toHaveLength((skirted.positions.length / 3) * 4);
  });

  it('keeps positions, normals and splat identical on active vertices with sparse sampling', () => {
    const assertVertexMatches = (
      sparse: NonNullable<ReturnType<typeof buildFarTerrainTile>>,
      full: NonNullable<ReturnType<typeof buildFarTerrainTile>>,
      index: number,
    ): void => {
      for (let axis = 0; axis < 3; axis += 1) {
        expect(sparse.positions[index * 3 + axis]).toBe(full.positions[index * 3 + axis]);
        expect(sparse.normals[index * 3 + axis]).toBe(full.normals[index * 3 + axis]);
      }
      sparse.splat.forEach((groupData, group) => {
        for (let lane = 0; lane < 4; lane += 1) {
          expect(groupData[index * 4 + lane]).toBe(full.splat[group]?.[index * 4 + lane]);
        }
      });
    };
    const levels: readonly FarTerrainLevel[] = [
      { tileChunks: 4, cells: 8, radiusTiles: 2 },
      { tileChunks: 16, cells: 8, radiusTiles: 2 },
    ];
    for (const level of levels) {
      const covered = (cx: number, cz: number) =>
        cx < level.tileChunks / 2 && cz < level.tileChunks / 2;
      const full = buildFarTerrainTile(layout, level, { cx: 0, cz: 0 }, NOTHING_COVERED);
      const sparse = buildFarTerrainTile(layout, level, { cx: 0, cz: 0 }, covered);
      if (!full || !sparse) throw new Error('expected non-null far terrain tiles');
      const baseVerts = (level.cells + 1) ** 2;
      const checked = new Set<number>();
      for (const index of sparse.indices) {
        if (index >= baseVerts || checked.has(index)) continue;
        checked.add(index);
        assertVertexMatches(sparse, full, index);
      }
      expect(checked.size).toBeGreaterThan(0);
    }
  });
});
