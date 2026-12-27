import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import {
  LITE_CLOSE_TEXTURE_SCALE,
  MICRO_PROP_MAX_HEIGHT_M,
  type ShrinkDecoder,
  closeTextureScaleFor,
  shrinkTextures,
  textureScaleForModel,
} from './world-texture-shrink';

const SIZE_PX = 1024;

function sceneWithTextures(sizePx = SIZE_PX): Scene {
  const engine = new NullEngine({
    renderWidth: 64,
    renderHeight: 64,
    textureSize: sizePx,
    deterministicLockstep: false,
    lockstepMaxSteps: 1,
  });
  return new Scene(engine);
}

function loadedTexture(scene: Scene): Texture {
  const texture = new Texture(null, scene, { invertY: false, mimeType: 'image/webp' });
  texture.updateURL('data:arvore#image0', new Uint8Array([1, 2, 3, 4]));
  return texture;
}

function recordingDecoder(sizes: [number, number][]): ShrinkDecoder {
  return (_image, width, height) => {
    sizes.push([width, height]);
    return Promise.resolve({ width, height, close: () => undefined } as ImageBitmap);
  };
}

describe('Texture shrink for the Lite close-up models', () => {
  it('halves only the -ultra files on Lite', () => {
    expect(closeTextureScaleFor('lite', 'ultra')).toBe(LITE_CLOSE_TEXTURE_SCALE);
    expect(closeTextureScaleFor('lite', 'lite')).toBe(1);
    expect(closeTextureScaleFor('balanced', 'ultra')).toBe(1);
    expect(closeTextureScaleFor('ultra', 'ultra')).toBe(1);
  });

  it('shrinks micro-prop textures (<= 2 m) even on balanced and ultra tiers', () => {
    expect(textureScaleForModel('ultra', 'ultra', MICRO_PROP_MAX_HEIGHT_M)).toBe(
      LITE_CLOSE_TEXTURE_SCALE,
    );
    expect(textureScaleForModel('balanced', 'lite', 0.8)).toBe(LITE_CLOSE_TEXTURE_SCALE);
    expect(textureScaleForModel('ultra', 'ultra', 12)).toBe(1);
    expect(textureScaleForModel('lite', 'ultra', 12)).toBe(LITE_CLOSE_TEXTURE_SCALE);
  });

  it('reloads each texture from its own image at half the size', async () => {
    const scene = sceneWithTextures();
    const texture = loadedTexture(scene);
    const sizes: [number, number][] = [];
    await shrinkTextures([texture], 0.5, recordingDecoder(sizes));
    expect(sizes).toEqual([[SIZE_PX / 2, SIZE_PX / 2]]);
    expect(texture.url).toBe('data:arvore#image0#metade');
    scene.getEngine().dispose();
  });

  it('leaves full-size loads, small textures and textures without bytes alone', async () => {
    const scene = sceneWithTextures(128);
    const small = loadedTexture(scene);
    const empty = new Texture(null, scene);
    const sizes: [number, number][] = [];
    await shrinkTextures([small, empty], 0.5, recordingDecoder(sizes));
    await shrinkTextures([small], 1, recordingDecoder(sizes));
    expect(sizes).toEqual([]);
    expect(small.url).toBe('data:arvore#image0');
    scene.getEngine().dispose();
  });

  it('skips ktx2 textures by mimeType, extension, or magic header', async () => {
    const scene = sceneWithTextures();
    const byMime = new Texture(null, scene, { invertY: false, mimeType: 'image/ktx2' });
    byMime.updateURL('data:arvore#image0', new Uint8Array([1, 2, 3, 4]));
    const byMagic = new Texture(null, scene, { invertY: false, mimeType: 'image/webp' });
    byMagic.updateURL(
      'data:arvore#image1',
      new Uint8Array([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    const byUrl = new Texture(null, scene, { invertY: false });
    byUrl.updateURL('https://cdn.example/tex.ktx2', new Uint8Array([1, 2, 3, 4]));
    const sizes: [number, number][] = [];
    await shrinkTextures([byMime, byMagic, byUrl], 0.5, recordingDecoder(sizes));
    expect(sizes).toEqual([]);
    scene.getEngine().dispose();
  });
});
