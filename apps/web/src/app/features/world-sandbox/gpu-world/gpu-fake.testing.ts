import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';

/** Placa de mentira para os testes: guarda o que foi criado, escrito e mandado rodar. */
export interface FakeGpu {
  readonly device: GPUDevice;
  readonly encoder: GPUCommandEncoder;
  readonly engine: WebGPUEngine;
  readonly texture: (width: number, height: number, samples: number) => GPUTexture;
  readonly textures: Record<string, unknown>[];
  readonly shaders: string[];
  readonly dispatches: number[][];
  readonly writes: { readonly label: string; readonly at: number; readonly bytes: number }[];
  readonly destroyed: string[];
  readonly copies: string[];
}

type FakeBuffer = { readonly destroy: () => void };

function fakeEngine(
  device: unknown,
  buffer: (descriptor: { label: string; size: number }) => FakeBuffer,
) {
  return {
    _device: device,
    createStorageBuffer: (size: number, _flags: number, label: string) => {
      const resource = buffer({ label, size });
      return { underlyingResource: resource };
    },
    _releaseBuffer: ({ underlyingResource }: { underlyingResource: FakeBuffer | null }) => {
      underlyingResource?.destroy();
      return true;
    },
    _storageBuffers: [],
  };
}

export function fakeGpu(): FakeGpu {
  const textures: Record<string, unknown>[] = [];
  const shaders: string[] = [];
  const dispatches: number[][] = [];
  const writes: { label: string; at: number; bytes: number }[] = [];
  const destroyed: string[] = [];
  const copies: string[] = [];
  const buffer = ({ label, size }: { label: string; size: number }) => ({
    label,
    size,
    destroy: () => destroyed.push(label),
    mapAsync: () => Promise.resolve(),
    getMappedRange: () => new ArrayBuffer(size),
    unmap: () => undefined,
  });
  const pass = {
    setPipeline: () => undefined,
    setBindGroup: () => undefined,
    dispatchWorkgroups: (x: number, y = 1, z = 1) => dispatches.push([x, y, z]),
    end: () => undefined,
  };
  const encoder = {
    beginComputePass: () => pass,
    clearBuffer: () => undefined,
    copyBufferToBuffer: (from: { label: string }) => copies.push(from.label),
    finish: () => ({}),
  };
  const device = {
    createTexture: (descriptor: Record<string, unknown>) => {
      textures.push(descriptor);
      return { createView: () => ({}), destroy: () => destroyed.push('textura') };
    },
    createBuffer: buffer,
    createShaderModule: ({ code }: { code: string }) => {
      shaders.push(code);
    },
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: (descriptor: unknown) => descriptor,
    createCommandEncoder: () => encoder,
    queue: {
      submit: () => undefined,
      writeBuffer: (target: { label: string }, at: number, data: { byteLength: number }) =>
        writes.push({ label: target.label, at, bytes: data.byteLength }),
    },
  };
  return {
    device: device as unknown as GPUDevice,
    encoder: encoder as unknown as GPUCommandEncoder,
    engine: fakeEngine(device, buffer) as unknown as WebGPUEngine,
    texture: (width, height, sampleCount) =>
      ({ width, height, sampleCount, createView: () => ({}) }) as unknown as GPUTexture,
    textures,
    shaders,
    dispatches,
    writes,
    destroyed,
    copies,
  };
}
