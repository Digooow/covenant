import { describe, expect, it } from 'vitest';
import {
  bindBuffers,
  createComputeBuffer,
  createComputePipeline,
  createSharedBuffer,
  gpuBufferOf,
} from './gpu-buffers.util';
import { fakeGpu } from './gpu-fake.testing';
import { GPU_BUFFER_USE } from './gpu-flags.model';

describe('buffers da placa', () => {
  it('a mesma conta compila uma vez por placa', () => {
    const gpu = fakeGpu();
    const first = createComputePipeline(gpu.device, 'a', 'codigo');
    expect(createComputePipeline(gpu.device, 'a', 'codigo')).toBe(first);
    createComputePipeline(gpu.device, 'b', 'outro');
    expect(gpu.shaders).toEqual(['codigo', 'outro']);
  });

  it('o buffer dividido com o Babylon chega às contas', () => {
    const gpu = fakeGpu();
    const shared = createSharedBuffer(gpu.engine, 64, 'vertex', 'matrizes');
    expect(gpuBufferOf(shared).label).toBe('matrizes');
  });

  it('liga buffers e texturas na ordem do shader', () => {
    const gpu = fakeGpu();
    const pipeline = createComputePipeline(gpu.device, 'a', 'codigo');
    const buffer = createComputeBuffer(gpu.device, 16, 'dados', GPU_BUFFER_USE.UNIFORM);
    const view = {} as GPUTextureView;
    const group = bindBuffers(gpu.device, pipeline, [buffer, view]);
    expect(group).toMatchObject({
      entries: [
        { binding: 0, resource: { buffer } },
        { binding: 1, resource: view },
      ],
    });
  });
});
