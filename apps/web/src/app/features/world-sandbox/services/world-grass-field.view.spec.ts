import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { GRASS_PROFILES, NEAR_GRID } from './world-ground-cover.model';
import type { WorldGenPool } from './world-gen.pool';
import { GRASS_STREAMING, createGrassField, tilesAround } from './world-grass-field.view';

function createTestScene(): { readonly scene: Scene; readonly dispose: () => void } {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const SETTLE_FRAME_LIMIT = 4000;

describe('Grass field view', () => {
  it('orders wanted tiles from the nearest outwards', () => {
    const tiles = tilesAround(0, 0, GRASS_PROFILES.lite.radiusM, NEAR_GRID.tileM);
    expect(tiles.length).toBeGreaterThan(4);
    expect(tiles[0]?.distance).toBeLessThanOrEqual(tiles.at(-1)?.distance ?? 0);
  });

  it('streams a fixed budget of tiles per update and drops tiles left behind', () => {
    const { scene, dispose } = createTestScene();
    const field = createGrassField(scene, layout, 'lite');
    field.update(-309, 20);
    field.update(-309, 20);
    expect(field.tileCount()).toBe(GRASS_STREAMING.BUILDS_PER_FRAME * 2);
    const meshes = scene.meshes.filter((mesh) => mesh.name.startsWith('world-grass-'));
    expect(meshes.length).toBeGreaterThan(0);
    field.update(5000, 5000);
    expect(field.tileCount()).toBe(GRASS_STREAMING.BUILDS_PER_FRAME);
    dispose();
  });

  it('primes near tiles around spawn immediately before the first walk update', () => {
    const { scene, dispose } = createTestScene();
    const field = createGrassField(scene, layout, 'lite');
    field.prime?.(-309, 20);
    expect(field.tileCount()).toBeGreaterThan(GRASS_STREAMING.BUILDS_PER_FRAME * 2);
    expect(scene.meshes.some((mesh) => mesh.name.startsWith('world-grass-'))).toBe(true);
    dispose();
  });

  it('keeps the settled field untouched while the player stands still and resumes on a walk', () => {
    const { scene, dispose } = createTestScene();
    const field = createGrassField(scene, layout, 'lite');
    let previous = -1;
    for (let frame = 0; frame < SETTLE_FRAME_LIMIT && field.tileCount() !== previous; frame += 1) {
      previous = field.tileCount();
      field.update(-309, 20);
    }
    const grassMeshes = () =>
      scene.meshes
        .filter((mesh) => mesh.name.startsWith('world-grass-') && mesh.isEnabled())
        .map((mesh) => mesh.name);
    const settledMeshes = grassMeshes();
    field.update(-309, 20);
    field.update(-309.1, 20);
    expect(field.tileCount()).toBe(previous);
    expect(grassMeshes()).toEqual(settledMeshes);
    field.update(-309 + NEAR_GRID.tileM * 3, 20);
    expect(grassMeshes()).not.toEqual(settledMeshes);
    dispose();
  }, 90_000);

  it('asks the workers for grass only when the wanted tiles change', () => {
    const { scene, dispose } = createTestScene();
    const enqueueGrassTile = vi.fn(() => () => undefined);
    const pool = { isActive: () => true, enqueueGrassTile } as unknown as WorldGenPool;
    const field = createGrassField(scene, layout, 'lite', pool);

    field.update(-309, 20);
    const firstAsk = enqueueGrassTile.mock.calls.length;
    expect(firstAsk).toBeGreaterThan(0);
    field.update(-309, 20);
    field.update(-308, 20);
    expect(enqueueGrassTile).toHaveBeenCalledTimes(firstAsk);

    field.update(-309 + NEAR_GRID.tileM * 4, 20);
    expect(enqueueGrassTile.mock.calls.length).toBeGreaterThan(firstAsk);
    dispose();
  });

  it('never asks the workers again for a tile still waiting on them while flying', () => {
    const { scene, dispose } = createTestScene();
    const waiting = new Set<string>();
    let repeats = 0;
    const enqueueGrassTile = vi.fn(
      (_map: unknown, tile: { tx: number; tz: number }, _tier: unknown, ring: string) => {
        const key = `${ring}:${tile.tx},${tile.tz}`;
        if (waiting.has(key)) repeats += 1;
        waiting.add(key);
        return () => waiting.delete(key);
      },
    );
    const pool = { isActive: () => true, enqueueGrassTile } as unknown as WorldGenPool;
    const field = createGrassField(scene, layout, 'lite', pool);
    for (let step = 0; step < 30; step += 1) field.update(-309 + step * 7, 20);
    expect(enqueueGrassTile.mock.calls.length).toBeGreaterThan(0);
    expect(repeats).toBe(0);
    dispose();
  });

  it('pauses grass streaming and cancels pending jobs during fast flight or high altitude', () => {
    const { scene, dispose } = createTestScene();
    const cancel = vi.fn();
    const enqueueGrassTile = vi.fn(() => cancel);
    const pool = { isActive: () => true, enqueueGrassTile } as unknown as WorldGenPool;
    const field = createGrassField(scene, layout, 'lite', pool);

    field.update(-309, 20);
    const firstAsk = enqueueGrassTile.mock.calls.length;
    expect(firstAsk).toBeGreaterThan(0);

    field.update(-200, 20, { flying: true, speedMps: GRASS_STREAMING.FAST_FLIGHT_SPEED_MPS });
    expect(cancel).toHaveBeenCalledTimes(firstAsk);
    expect(enqueueGrassTile).toHaveBeenCalledTimes(firstAsk);

    field.update(-100, 20, { flying: true, speedMps: 5, altitudeAboveGroundM: 180 });
    expect(enqueueGrassTile).toHaveBeenCalledTimes(firstAsk);

    field.update(-100, 20, { flying: true, speedMps: 10, altitudeAboveGroundM: 10 });
    expect(enqueueGrassTile.mock.calls.length).toBeGreaterThan(firstAsk);
    dispose();
  });

  it('disposes every tile mesh and material', () => {
    const { scene, dispose } = createTestScene();
    const field = createGrassField(scene, layout, 'ultra');
    field.update(-309, 20);
    field.dispose();
    expect(field.tileCount()).toBe(0);
    expect(scene.meshes.filter((mesh) => mesh.name.startsWith('world-'))).toHaveLength(0);
    expect(scene.materials.some((material) => material.name.startsWith('world-'))).toBe(false);
    dispose();
  });
});
