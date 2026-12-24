import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_BIOMES,
  type WorldBiome,
  getWorldMapLayout,
  sampleLandness,
  sampleSurfaceHeight,
  worldPeriod,
  worldSpawnPosition,
} from '@covenant/shared';
import { chunkKeyAt } from './world-hex-chunk.model';
import { TERRAIN_GRID, chunkOrigin, splatWeightsAt } from './world-terrain-surface.model';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const spawn = worldSpawnPosition(layout);
const spawnKey = chunkKeyAt(layout, spawn.x, spawn.z);
const SPAN = TERRAIN_GRID.CELLS_X + 1;
const FLAT = { dx: 0, dz: 0 };
const onlyBiome = (biome: WorldBiome) =>
  Object.fromEntries(WORLD_BIOMES.map((name) => [name, name === biome ? 1 : 0])) as Record<
    WorldBiome,
    number
  >;

function landPoint(fits: (landness: number) => boolean): { x: number; z: number } {
  for (let step = 0; step < 4_000; step += 1) {
    const point = { x: spawn.x + step * 5, z: spawn.z };
    if (fits(sampleLandness(layout, point))) return point;
  }
  throw new Error('nenhum ponto assim a leste da praça');
}

function coastPoint(): { x: number; z: number } {
  return landPoint((landness) => landness > 0 && landness < 0.006);
}

describe('World terrain surface', () => {
  it('builds an upward-facing grid sampled from the smooth surface', () => {
    const surface = buildTerrainSurfaceWithHeightField(layout, { cx: 7, cz: 5 }).surface;
    const vertices = (TERRAIN_GRID.CELLS_X + 1) * (TERRAIN_GRID.CELLS_Z + 1);
    expect(surface.positions).toHaveLength(vertices * 3);
    expect(surface.normals).toHaveLength(vertices * 3);
    expect(surface.indices).toHaveLength(TERRAIN_GRID.CELLS_X * TERRAIN_GRID.CELLS_Z * 6);
    for (let offset = 1; offset < surface.normals.length; offset += 3) {
      expect(surface.normals[offset]).toBeGreaterThan(0);
    }
    const origin = chunkOrigin(layout, { cx: 7, cz: 5 });
    expect(surface.positions[1]).toBeCloseTo(sampleSurfaceHeight(layout, origin), 6);
  });

  it('winds triangles so the ground faces the sky', () => {
    const surface = buildTerrainSurfaceWithHeightField(layout, spawnKey).surface;
    const computed: number[] = [];
    VertexData.ComputeNormals(surface.positions, surface.indices, computed);
    for (let offset = 1; offset < computed.length; offset += 3) {
      expect(computed[offset]).toBeGreaterThan(0);
    }
  });

  it('stitches neighbouring chunks without seams', () => {
    const left = buildTerrainSurfaceWithHeightField(layout, spawnKey).surface;
    const right = buildTerrainSurfaceWithHeightField(layout, {
      cx: spawnKey.cx + 1,
      cz: spawnKey.cz,
    }).surface;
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
    const here = buildTerrainSurfaceWithHeightField(layout, spawnKey).surface;
    const lapped = buildTerrainSurfaceWithHeightField(layout, {
      cx: spawnKey.cx + chunksX,
      cz: spawnKey.cz,
    }).surface;
    // Float32 a ~100 km da origem guarda ~1 cm: a volta confere no centímetro.
    expect(lapped.positions[0]).toBeCloseTo((here.positions[0] ?? 0) + worldPeriod(layout).x, 1);
    expect(lapped.positions[1]).toBeCloseTo(here.positions[1] ?? Number.NaN, 4);
  });

  it('paints shores with sand, steep slopes with rock and the plaza with a path', () => {
    const far = { x: spawn.x + 400, z: spawn.z + 400 };
    const coast = coastPoint();
    expect(splatWeightsAt(layout, coast, 0.1, FLAT, onlyBiome('campo')).areia).toBe(1);
    const inland = landPoint((landness) => landness > 0.3);
    expect(splatWeightsAt(layout, inland, 0.1, FLAT, onlyBiome('campo')).areia).toBe(0);
    expect(splatWeightsAt(layout, far, 3, { dx: 1.6, dz: 0 }).rocha).toBe(1);
    expect(splatWeightsAt(layout, spawn, spawn.y, FLAT).caminho).toBe(1);
    const weights = Object.values(splatWeightsAt(layout, far, 3, { dx: 0.4, dz: 0.1 }));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    expect(total).toBeLessThanOrEqual(1 + 1e-9);
    weights.forEach((weight) => expect(weight).toBeGreaterThanOrEqual(0));
  });

  it('keeps swamp shores muddy instead of sandy', () => {
    const far = { x: spawn.x + 400, z: spawn.z + 400 };
    const swamp = splatWeightsAt(layout, far, 0.1, FLAT, onlyBiome('pantano'));
    expect(swamp.areia).toBe(0);
    expect(swamp.lama).toBeGreaterThan(0);
  });

  it('closes the desert and quarry floors with no grass left under them', () => {
    const far = { x: spawn.x + 400, z: spawn.z + 400 };
    for (const biome of ['deserto', 'pedreira', 'vulcanico'] as const) {
      const weights = Object.values(splatWeightsAt(layout, far, 3, FLAT, onlyBiome(biome)));
      expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 9);
    }
  });

  it('keeps flower patches and flat hilltop rock out of the plain meadow', () => {
    const far = { x: spawn.x + 400, z: spawn.z + 400 };
    for (const step of [0, 37, 91, 143]) {
      const point = { x: far.x + step, z: far.z - step };
      const meadow = splatWeightsAt(layout, point, 12, FLAT, onlyBiome('campo'));
      expect(meadow['grama-flores']).toBe(0);
      expect(meadow.rocha).toBe(0);
    }
    expect(splatWeightsAt(layout, far, 12, FLAT, onlyBiome('pedreira')).rocha).toBeGreaterThan(0);
  });

  it('packs the twelve blend weights into the three vertex attributes', () => {
    const surface = buildTerrainSurfaceWithHeightField(layout, spawnKey).surface;
    const vertices = surface.positions.length / 3;
    expect(surface.splat).toHaveLength(TERRAIN_SPLAT_ATTRIBUTES.length);
    surface.splat.forEach((values) => expect(values).toHaveLength(vertices * 4));
    expect(Math.max(...(surface.splat[0] ?? []))).toBeGreaterThan(0);
  });
});
