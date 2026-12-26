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

  it('decodes one bitmap at a time and closes it right after packing', async () => {
    const pixel = new Uint8ClampedArray(SIZE * SIZE * 4).fill(9);
    let openBitmaps = 0;
    let maxOpenBitmaps = 0;
    const close = vi.fn(() => {
      openBitmaps -= 1;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob()) })),
    );
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => {
        openBitmaps += 1;
        maxOpenBitmaps = Math.max(maxOpenBitmaps, openBitmaps);
        return Promise.resolve({ close });
      }),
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
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(maxOpenBitmaps).toBe(1);
    expect(openBitmaps).toBe(0);
    expect(close).toHaveBeenCalledTimes(TERRAIN_LAYERS.length);
  });

  it('closes the decoded bitmap and aborts remaining layers when one fails to decode', async () => {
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
          return {
            drawImage: vi.fn(),
            getImageData: () => ({ data: new Uint8ClampedArray(SIZE * SIZE * 4) }),
          };
        }
      },
    );
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, SIZE, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(calls).toBe(2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('decodes textures in a dedicated worker and terminates it on completion (MEL-92)', async () => {
    const packed = new Uint8Array(SIZE * SIZE * 4 * TERRAIN_LAYERS.length).fill(42);
    const terminate = vi.fn();
    let onMessage: ((event: MessageEvent) => void) | null = null;
    let postedUrls: string[] = [];
    const worker = {
      addEventListener: (type: string, cb: (event: MessageEvent) => void) => {
        if (type === 'message') onMessage = cb;
      },
      postMessage: (msg: { readonly urls: readonly string[] }) => {
        postedUrls = [...msg.urls];
        queueMicrotask(() => onMessage?.({ data: { ok: true, packed } } as MessageEvent));
      },
      terminate,
    } as unknown as Worker;

    const layers = createTerrainTextureArray(
      scene,
      PAINTED_TERRAIN_LOOK,
      SIZE,
      (target) => createFakeArrayTexture(target, uploads),
      4,
      () => worker,
    );
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(uploads[0]).toBe(packed);
    expect(postedUrls[0]).toMatch(/\/assets\/game\/textures\/terrain\/tex_terreno_/);
    expect(postedUrls[0]).not.toContain('/mundo/assets/');
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('terminates the texture worker on dispose and falls back to grey on worker failure (MEL-92)', async () => {
    const terminateA = vi.fn();
    const pendingWorker = {
      addEventListener: vi.fn(),
      postMessage: vi.fn(),
      terminate: terminateA,
    } as unknown as Worker;
    const disposed = createTerrainTextureArray(
      scene,
      PAINTED_TERRAIN_LOOK,
      SIZE,
      (target) => createFakeArrayTexture(target, uploads),
      4,
      () => pendingWorker,
    );
    disposed.texture.dispose();
    expect(terminateA).toHaveBeenCalledTimes(1);

    const terminateB = vi.fn();
    let onError: ((event: { message?: string }) => void) | null = null;
    const failingWorker = {
      addEventListener: (type: string, cb: (event: { message?: string }) => void) => {
        if (type === 'error') onError = cb;
      },
      postMessage: () => {
        queueMicrotask(() => onError?.({ message: 'worker crashed' }));
      },
      terminate: terminateB,
    } as unknown as Worker;
    const fallback = createTerrainTextureArray(
      scene,
      PAINTED_TERRAIN_LOOK,
      SIZE,
      (target) => createFakeArrayTexture(target, uploads),
      4,
      () => failingWorker,
    );
    await vi.waitFor(() => expect(fallback.isLoaded()).toBe(true));
    expect(terminateB).toHaveBeenCalledTimes(1);
    expect(uploads[0]?.every((v) => v === 150)).toBe(true);
  });

  it('resolves relative asset URLs from origin root even on nested routes (MEL-99)', async () => {
    const previousPath = globalThis.location.pathname;
    globalThis.history.replaceState({}, '', '/mundo/explorar');
    const packed = new Uint8Array(SIZE * SIZE * 4 * TERRAIN_LAYERS.length).fill(11);
    let postedUrls: string[] = [];
    let onMessage: ((event: MessageEvent) => void) | null = null;
    const terminate = vi.fn();
    const worker = {
      addEventListener: (type: string, cb: (event: MessageEvent) => void) => {
        if (type === 'message') onMessage = cb;
      },
      postMessage: (msg: { readonly urls: readonly string[] }) => {
        postedUrls = [...msg.urls];
        queueMicrotask(() => onMessage?.({ data: { ok: true, packed } } as MessageEvent));
      },
      terminate,
    } as unknown as Worker;
    try {
      const layers = createTerrainTextureArray(
        scene,
        PAINTED_TERRAIN_LOOK,
        SIZE,
        (target) => createFakeArrayTexture(target, uploads),
        4,
        () => worker,
      );
      await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
      expect(postedUrls[0]).toMatch(/^https?:\/\/[^/]+\/assets\/game\/textures\/terrain\//);
      expect(postedUrls[0]).not.toContain('/mundo/assets/');
      expect(terminate).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.history.replaceState({}, '', previousPath);
    }
  });

  it('falls back to main-thread decoding when the worker fails and fetch succeeds (MEL-99)', async () => {
    const pixel = new Uint8ClampedArray(SIZE * SIZE * 4).fill(33);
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
    const terminate = vi.fn();
    let onError: ((event: { message?: string }) => void) | null = null;
    const failingWorker = {
      addEventListener: (type: string, cb: (event: { message?: string }) => void) => {
        if (type === 'error') onError = cb;
      },
      postMessage: () => {
        queueMicrotask(() => onError?.({ message: 'worker crashed' }));
      },
      terminate,
    } as unknown as Worker;
    const layers = createTerrainTextureArray(
      scene,
      PAINTED_TERRAIN_LOOK,
      SIZE,
      (target) => createFakeArrayTexture(target, uploads),
      4,
      () => failingWorker,
    );
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(uploads[0]?.[0]).toBe(33);
  });
});
