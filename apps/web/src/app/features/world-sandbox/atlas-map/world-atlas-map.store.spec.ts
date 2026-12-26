import { TestBed } from '@angular/core/testing';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import {
  ATLAS_MAP_IMAGE,
  type AtlasMapDiskCache,
  atlasImageMatchesWorld,
  atlasSampleIndices,
  bakedAtlasMapUrl,
  loadBakedAtlasImage,
  openAtlasMapDiskCache,
} from './world-atlas-map.image';
import {
  ATLAS_MAP_CONFIG,
  AtlasMapRaster,
  nearbyAtlasView,
  worldAtlasView,
} from './world-atlas-map.model';
import { ATLAS_MAP_IMAGE_SOURCES, AtlasMapRasterStore } from './world-atlas-map.store';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const noIdle = () => Promise.resolve();

/** Imagem do tamanho do raster com só os pixels de conferência preenchidos com a cor atual. */
function sampledImage(raster: AtlasMapRaster): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(raster.rgba.length);
  for (const index of atlasSampleIndices(raster.view.pixels)) {
    const offset = index * ATLAS_MAP_CONFIG.RGBA_STRIDE;
    rgba.set([...raster.colorAt(index), ATLAS_MAP_CONFIG.OPAQUE], offset);
  }
  return rgba;
}

function fakeDisk(initial: Uint8ClampedArray | null = null) {
  const writes: Uint8ClampedArray[] = [];
  const disk: AtlasMapDiskCache = {
    read: () => Promise.resolve(initial),
    write: (_mapId, rgba) => writes.push(rgba),
  };
  return { disk, writes };
}

function createStore(baked: Uint8ClampedArray | null, disk: AtlasMapDiskCache | null) {
  const urls: string[] = [];
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ATLAS_MAP_IMAGE_SOURCES,
        useValue: {
          loadBaked: (url: string) => {
            urls.push(url);
            return Promise.resolve(baked);
          },
          openDisk: () => Promise.resolve(disk),
          idle: noIdle,
        },
      },
    ],
  });
  return { store: TestBed.inject(AtlasMapRasterStore), urls };
}

describe('Atlas map ready-made image', () => {
  it('spreads the check pixels over the whole map, always the same ones', () => {
    const pixels = ATLAS_MAP_CONFIG.WORLD_PIXELS;
    const indices = atlasSampleIndices(pixels);
    expect(indices).toHaveLength(ATLAS_MAP_IMAGE.SAMPLE_COUNT);
    expect(new Set(indices).size).toBe(indices.length);
    expect(indices.every((index) => index >= 0 && index < pixels * pixels)).toBe(true);
    expect(atlasSampleIndices(pixels)).toEqual(indices);
    expect(bakedAtlasMapUrl(layout.mapId)).toBe('/assets/world/atlas-mapa-atlas.png');
  });

  it('accepts an image painted by the current world and refuses a changed one', async () => {
    const view = { ...nearbyAtlasView(worldSpawnPosition(layout)), pixels: 8 };
    const painted = new AtlasMapRaster(layout, view);
    painted.paint(Number.POSITIVE_INFINITY);
    const fresh = new AtlasMapRaster(layout, view);
    expect(await atlasImageMatchesWorld(fresh, painted.rgba, noIdle)).toBe(true);

    const changed = painted.rgba.slice();
    const first = (atlasSampleIndices(view.pixels)[0] ?? 0) * ATLAS_MAP_CONFIG.RGBA_STRIDE;
    changed[first] = ((changed[first] ?? 0) + 128) % 256;
    expect(await atlasImageMatchesWorld(fresh, changed, noIdle)).toBe(false);
    expect(await atlasImageMatchesWorld(fresh, new Uint8ClampedArray(4), noIdle)).toBe(false);

    fresh.fill(painted.rgba);
    expect(fresh.done).toBe(true);
    expect(fresh.rgba).toEqual(painted.rgba);
  });
});

/** IndexedDB de mentira: guarda num Map e responde aos pedidos logo em seguida. */
function fakeIndexedDb(): IDBFactory {
  const rows = new Map<unknown, unknown>();
  const respond = <T>(result: T) => {
    const listeners = new Map<string, () => void>();
    setTimeout(() => listeners.get('success')?.(), 0);
    return {
      result,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
    };
  };
  const objectStore = {
    get: (key: unknown) => respond(rows.get(key)),
    put: (value: unknown, key: unknown) => rows.set(key, value),
  };
  const db = { transaction: () => ({ objectStore: () => objectStore }) };
  return {
    open: () => respond({ ...db, createObjectStore: () => objectStore }),
  } as unknown as IDBFactory;
}

describe('Atlas map disk copy', () => {
  it('saves and reads back the painted world, and stays off without IndexedDB', async () => {
    expect(await openAtlasMapDiskCache(null)).toBeNull();
    const disk = await openAtlasMapDiskCache(fakeIndexedDb());
    expect(await disk?.read(layout.mapId)).toBeNull();
    disk?.write(layout.mapId, new Uint8ClampedArray([1, 2, 3, 4]));
    expect(await disk?.read(layout.mapId)).toEqual(new Uint8ClampedArray([1, 2, 3, 4]));
  });

  it('skips the built image where the browser cannot decode it', async () => {
    expect(await loadBakedAtlasImage(bakedAtlasMapUrl(layout.mapId), 288)).toBeNull();
  });
});

describe('AtlasMapRasterStore', () => {
  const worldImage = () => sampledImage(new AtlasMapRaster(layout, worldAtlasView(layout)));

  it('opens the whole world from the built image and keeps it between openings', async () => {
    const { disk, writes } = fakeDisk();
    const { store, urls } = createStore(worldImage(), disk);
    await store.prepare(layout);
    await store.prepare(layout);
    expect(urls).toEqual([bakedAtlasMapUrl(layout.mapId)]);

    const world = store.cacheFor(layout).rasterFor('mundo', null);
    expect(world.done).toBe(true);
    expect(store.revision()).toBe(1);
    expect(store.cacheFor(layout).rasterFor('mundo', null)).toBe(world);
    store.remember(world);
    await Promise.resolve();
    expect(writes).toHaveLength(0);
  });

  it('falls back to the copy saved on disk when the built image is from an older world', async () => {
    const { disk } = fakeDisk(worldImage());
    const { store } = createStore(new Uint8ClampedArray(worldImage().length), disk);
    await store.prepare(layout);
    expect(store.cacheFor(layout).rasterFor('mundo', null).done).toBe(true);
  });

  it('paints when nothing ready-made matches, then saves the painting for next time', async () => {
    const { disk, writes } = fakeDisk();
    const { store } = createStore(null, disk);
    await store.prepare(layout);
    const world = store.cacheFor(layout).rasterFor('mundo', null);
    expect(world.done).toBe(false);
    expect(store.revision()).toBe(0);

    store.remember(world);
    world.fill(worldImage());
    store.remember(world);
    store.remember(world);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writes).toHaveLength(1);
  });
});
