import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { PAINTED_TERRAIN_LOOK, TERRAIN_LAYERS } from './world-terrain-layers';
import {
  type TerrainArrayTexture,
  createTerrainTextureArray,
  terrainTextureUrl,
} from './world-terrain-texture-array';

function createFakeArrayTexture(scene: Scene, uploads: Uint8Array[]): TerrainArrayTexture {
  return Object.assign(new Texture(null, scene), {
    update: (data: Uint8Array) => {
      uploads.push(data);
    },
  });
}

const SIZE = 2;

describe('Terrain texture array', () => {
  let engine: NullEngine;
  let scene: Scene;
  let uploads: Uint8Array[];

  beforeEach(() => {
    uploads = [];
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    scene.dispose();
    engine.dispose();
  });

  it('builds one url per layer from the look', () => {
    expect(terrainTextureUrl(PAINTED_TERRAIN_LOOK, 'lama')).toBe(
      'assets/game/textures/terrain/tex_terreno_lama.webp',
    );
  });

  it('packs every decoded layer into one upload and then reports loaded', async () => {
    const pixel = new Uint8ClampedArray(SIZE * SIZE * 4).fill(7);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob()) })),
    );
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ close: vi.fn() })),
    );
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return { drawImage: vi.fn(), getImageData: () => ({ data: pixel }) };
        }
      },
    );
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, SIZE, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    expect(layers.isLoaded()).toBe(false);
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(uploads[0]?.length).toBe(SIZE * SIZE * 4 * TERRAIN_LAYERS.length);
    expect(uploads[0]?.[0]).toBe(7);
  });

  it('falls back to a neutral grey when a texture cannot be fetched', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false })),
    );
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, SIZE, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(uploads[0]?.every((value) => value === uploads[0]?.[0])).toBe(true);
  });

  it('closes the decoded bitmaps when another layer fails to decode', async () => {
    const close = vi.fn();
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob()) })),
    );
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => {
        calls += 1;
        return calls === 2
          ? Promise.reject(new Error('webp quebrado'))
          : Promise.resolve({ close });
      }),
    );
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return { drawImage: vi.fn(), getImageData: vi.fn() };
        }
      },
    );
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, SIZE, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(close).toHaveBeenCalledTimes(TERRAIN_LAYERS.length - 1);
  });
});
