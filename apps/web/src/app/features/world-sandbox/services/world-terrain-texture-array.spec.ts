import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { PAINTED_TERRAIN_LOOK, TERRAIN_LAYERS } from './world-terrain-layers';
import { createTerrainTextureArray, terrainTextureUrl } from './world-terrain-texture-array';

const uploads = vi.hoisted(() => [] as Uint8Array[]);

vi.mock('@babylonjs/core/Materials/Textures/rawTexture2DArray', () => ({
  RawTexture2DArray: class {
    anisotropicFilteringLevel = 1;
    wrapU = 0;
    wrapV = 0;
    update(data: Uint8Array): void {
      uploads.push(data);
    }
    dispose(): void {
      uploads.length = 0;
    }
  },
}));

const SIZE = 2;

describe('Terrain texture array', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    uploads.length = 0;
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
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, SIZE);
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
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, SIZE);
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(uploads[0]?.every((value) => value === uploads[0]?.[0])).toBe(true);
  });
});
