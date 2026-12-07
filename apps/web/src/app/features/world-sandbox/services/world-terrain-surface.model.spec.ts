import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  sampleSurfaceHeight,
  worldPeriod,
  worldSpawnPosition,
} from '@covenant/shared';
import { chunkKeyAt } from './world-hex-chunk.model';
import {
  TERRAIN_GRID,
  buildTerrainSurface,
  chunkOrigin,
  splatWeightsAt,
} from './world-terrain-surface.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const spawn = worldSpawnPosition(layout);
const spawnKey = chunkKeyAt(layout, spawn.x, spawn.z);
const SPAN = TERRAIN_GRID.CELLS_X + 1;
const FLAT = { dx: 0, dz: 0 };
const FIELDS = { campo: 1, floresta: 0, planicie: 0, capimAlto: 0, pedreira: 0, deserto: 0 };

describe('World terrain surface', () => {
  it('builds an upward-facing grid sampled from the smooth surface', () => {
    const surface = buildTerrainSurface(layout, { cx: 7, cz: 5 });
    const vertices = (TERRAIN_GRID.CELLS_X + 1) * (TERRAIN_GRID.CELLS_Z + 1);
    expect(surface.positions).toHaveLength(vertices * 3);
    expect(surface.normals).toHaveLength(vertices * 3);
    expect(surface.splat).toHaveLength(vertices * 4);
    expect(surface.tint).toHaveLength(vertices * 3);
    expect(surface.indices).toHaveLength(TERRAIN_GRID.CELLS_X * TERRAIN_GRID.CELLS_Z * 6);
    for (let offset = 1; offset < surface.normals.length; offset += 3) {
      expect(surface.normals[offset]).toBeGreaterThan(0);
    }
    const origin = chunkOrigin(layout, { cx: 7, cz: 5 });
    expect(surface.positions[1]).toBeCloseTo(sampleSurfaceHeight(layout, origin), 6);
  });

  it('winds triangles so the ground faces the sky', () => {
    const surface = buildTerrainSurface(layout, spawnKey);
    const computed: number[] = [];
    VertexData.ComputeNormals(surface.positions, surface.indices, computed);
    for (let offset = 1; offset < computed.length; offset += 3) {
      expect(computed[offset]).toBeGreaterThan(0);
    }
  });

  it('stitches neighbouring chunks without seams', () => {
    const left = buildTerrainSurface(layout, spawnKey);
    const right = buildTerrainSurface(layout, { cx: spawnKey.cx + 1, cz: spawnKey.cz });
    for (let row = 0; row <= TERRAIN_GRID.CELLS_Z; row += 1) {
      const edge = (row * SPAN + SPAN - 1) * 3;
      const start = row * SPAN * 3;
      const rightEdge = right.positions.slice(start, start + 3);
      const leftEdge = left.positions.slice(edge, edge + 3);
      rightEdge.forEach((value, axis) =>
        expect(value).toBeCloseTo(leftEdge[axis] ?? Number.NaN, 6),
      );
    }
  });

  it('repeats the same relief after a full lap', () => {
    const chunksX = layout.columns / layout.chunkHexes;
    const here = buildTerrainSurface(layout, spawnKey);
    const lapped = buildTerrainSurface(layout, { cx: spawnKey.cx + chunksX, cz: spawnKey.cz });
    expect(lapped.positions[0]).toBeCloseTo((here.positions[0] ?? 0) + worldPeriod(layout).x, 3);
    expect(lapped.positions[1]).toBeCloseTo(here.positions[1] ?? Number.NaN, 4);
  });

  it('paints shores with sand, steep slopes with rock and the plaza with a path', () => {
    const far = { x: spawn.x + 400, z: spawn.z + 400 };
    expect(splatWeightsAt(layout, far, 0.1, FLAT, FIELDS)[2]).toBe(1);
    expect(splatWeightsAt(layout, far, 3, { dx: 1, dz: 0 }, FIELDS)[1]).toBe(1);
    expect(splatWeightsAt(layout, spawn, spawn.y, FLAT)[3]).toBe(1);
    const weights = splatWeightsAt(layout, far, 3, { dx: 0.35, dz: 0.1 });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    expect(total).toBeLessThanOrEqual(1 + 1e-9);
    weights.forEach((weight) => expect(weight).toBeGreaterThanOrEqual(0));
  });

  it('lets the biome add rock to quarries and sand to deserts', () => {
    const quarry = { ...FIELDS, campo: 0, pedreira: 1 };
    const desert = { ...quarry, pedreira: 0, deserto: 1 };
    const far = { x: spawn.x + 400, z: spawn.z + 400 };
    expect(splatWeightsAt(layout, far, 3, FLAT, quarry)[1]).toBeGreaterThan(0.2);
    expect(splatWeightsAt(layout, far, 3, FLAT, desert)[2]).toBeGreaterThan(0.3);
  });
});
