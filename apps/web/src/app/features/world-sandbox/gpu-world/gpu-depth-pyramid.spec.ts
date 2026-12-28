import { describe, expect, it } from 'vitest';
import { GpuDepthPyramid } from './gpu-depth-pyramid';
import { fakeGpu } from './gpu-fake.testing';

describe('GpuDepthPyramid', () => {
  it('vai de metade do quadro até um ponto, em potências de dois', () => {
    const gpu = fakeGpu();
    const source = gpu.texture(1920, 914, 4);
    const pyramid = new GpuDepthPyramid(gpu.device, source);
    expect(gpu.textures.at(-1)).toMatchObject({ size: [1024, 512], mipLevelCount: 11 });
    expect(pyramid.levelCount).toBe(11);
    expect([pyramid.sourceWidth, pyramid.sourceHeight]).toEqual([1920, 914]);
    pyramid.build(gpu.encoder);
    expect(gpu.dispatches).toHaveLength(11);
    expect(gpu.dispatches[0]).toEqual([128, 64, 1]);
    expect(gpu.dispatches.at(-1)).toEqual([1, 1, 1]);
    pyramid.dispose();
  });

  it('lê todas as amostras do quadro com bordas lisas', () => {
    const gpu = fakeGpu();
    const smooth = new GpuDepthPyramid(gpu.device, gpu.texture(64, 64, 4));
    expect(smooth.levelCount).toBe(6);
    expect(gpu.shaders[0]).toContain('texture_depth_multisampled_2d');
    const plain = new GpuDepthPyramid(gpu.device, gpu.texture(64, 64, 1));
    expect(plain.levelCount).toBe(6);
    expect(gpu.shaders[2]).toContain('var source: texture_depth_2d;');
  });
});
