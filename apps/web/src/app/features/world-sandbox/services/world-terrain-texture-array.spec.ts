import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { PAINTED_TERRAIN_LOOK, TERRAIN_LAYERS } from './world-terrain-layers';
import {
  type DecodedKtx2Layer,
  KTX2_UNCOMPRESSED_RGBA8,
  compressedBlockByteLength,
  isCompressedKtx2Format,
  packKtx2MipLevels,
  padCompressedMipRows,
  selectBaseMipIndex,
} from './world-terrain-ktx2.util';
import {
  type TerrainArrayTexture,
  createTerrainTextureArray,
  terrainTextureUrl,
} from './world-terrain-texture-array';

const KTX2_MAGIC = new Uint8Array([
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function createFakeArrayTexture(scene: Scene, uploads: Uint8Array[]): TerrainArrayTexture {
  return Object.assign(new Texture(null, scene), {
    update: (data: Uint8Array) => {
      uploads.push(data);
    },
  });
}

function makeDecodedLayer(fill: number, format = KTX2_UNCOMPRESSED_RGBA8): DecodedKtx2Layer {
  return {
    transcodedFormat: format,
    mipmaps: [
      { width: 8, height: 8, data: new Uint8Array(64).fill(fill) },
      { width: 4, height: 4, data: new Uint8Array(16).fill(fill + 1) },
    ],
  };
}

describe('Terrain texture array (KTX2)', () => {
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

  it('builds one ktx2 url per layer from the look', () => {
    expect(terrainTextureUrl(PAINTED_TERRAIN_LOOK, 'lama')).toBe(
      'assets/game/textures/terrain/tex_terreno_lama.ktx2',
    );
  });

  it('detects compressed formats and block byte sizes', () => {
    expect(isCompressedKtx2Format(KTX2_UNCOMPRESSED_RGBA8)).toBe(false);
    expect(isCompressedKtx2Format(36492)).toBe(true); // BC7
    expect(compressedBlockByteLength(36492)).toBe(16); // BC7
    expect(compressedBlockByteLength(33776)).toBe(8); // BC1
  });

  it('selects base mip level matching maxSize and packs all layers contiguously', () => {
    const layers = [makeDecodedLayer(10, 36492), makeDecodedLayer(20, 36492)];
    expect(selectBaseMipIndex(layers[0]!.mipmaps, 8)).toBe(0);
    expect(selectBaseMipIndex(layers[0]!.mipmaps, 4)).toBe(1);
    const packed = packKtx2MipLevels(layers, 4);
    expect(packed.width).toBe(4);
    expect(packed.height).toBe(4);
    expect(packed.depth).toBe(2);
    expect(packed.mipmaps).toHaveLength(1);
    expect(packed.mipmaps[0]!.data.slice(0, 16).every((b) => b === 11)).toBe(true);
    expect(packed.mipmaps[0]!.data.slice(16).every((b) => b === 21)).toBe(true);
  });

  it('pads compressed mip rows to 256-byte alignment for WebGPU', () => {
    const raw = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const padded = padCompressedMipRows(raw, 2, 4, 1);
    expect(padded.bytesPerRow).toBe(256);
    expect(padded.data.byteLength).toBe(512);
    expect(Array.from(padded.data.slice(0, 4))).toEqual([1, 2, 3, 4]);
    expect(Array.from(padded.data.slice(256, 260))).toEqual([5, 6, 7, 8]);
    const alreadyAligned = new Uint8Array(256);
    expect(padCompressedMipRows(alreadyAligned, 1, 256, 1).data).toBe(alreadyAligned);
  });

  it('fetches, decodes ktx2 layers and uploads packed mip level 0', async () => {
    const fetchUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        fetchUrls.push(url);
        return Promise.resolve({
          ok: true,
          arrayBuffer: () => Promise.resolve(KTX2_MAGIC.buffer.slice(0)),
        });
      }),
    );
    const layers = createTerrainTextureArray(
      scene,
      PAINTED_TERRAIN_LOOK,
      4,
      (target) => createFakeArrayTexture(target, uploads),
      4,
      { decodeKtx2: () => Promise.resolve(makeDecodedLayer(7)) },
    );
    expect(layers.isLoaded()).toBe(false);
    await vi.waitFor(() => expect(layers.isLoaded()).toBe(true));
    expect(fetchUrls).toHaveLength(TERRAIN_LAYERS.length);
    expect(fetchUrls[0]).toMatch(/^https?:\/\/[^/]+\/assets\/game\/textures\/terrain\//);
    expect(fetchUrls[0]).not.toContain('/mundo/assets/');
    expect(uploads[0]?.length).toBe(16 * TERRAIN_LAYERS.length);
    expect(uploads[0]?.[0]).toBe(8);
  });

  it('falls back to neutral grey on fetch failure or invalid ktx2 magic header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false })),
    );
    const failed = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, 2, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    await vi.waitFor(() => expect(failed.isLoaded()).toBe(true));
    expect(uploads[0]?.every((value) => value === 150)).toBe(true);

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          arrayBuffer: () => Promise.resolve(new Uint8Array(16).buffer),
        }),
      ),
    );
    const invalid = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, 2, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    await vi.waitFor(() => expect(invalid.isLoaded()).toBe(true));
    expect(uploads[1]?.every((value) => value === 150)).toBe(true);
  });

  it('aborts pending loads when disposed', () => {
    let aborted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
        });
        return new Promise(() => undefined);
      }),
    );
    const layers = createTerrainTextureArray(scene, PAINTED_TERRAIN_LOOK, 2, (target) =>
      createFakeArrayTexture(target, uploads),
    );
    layers.texture.dispose();
    expect(aborted).toBe(true);
  });
});
