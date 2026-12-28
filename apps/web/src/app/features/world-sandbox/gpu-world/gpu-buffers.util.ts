import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { GPU_BUFFER_USE } from './gpu-flags.model';

/** Buffer que a placa escreve nas contas e o Babylon lê como vértice ou como números de desenho. */
export function createSharedBuffer(
  engine: WebGPUEngine,
  bytes: number,
  use: 'vertex' | 'indirect',
  label: string,
): StorageBuffer {
  const extra =
    use === 'vertex'
      ? Constants.BUFFER_CREATIONFLAG_VERTEX
      : Constants.BUFFER_CREATIONFLAG_INDIRECT;
  return new StorageBuffer(engine, bytes, Constants.BUFFER_CREATIONFLAG_READWRITE | extra, label);
}

export function gpuBufferOf(buffer: StorageBuffer): GPUBuffer {
  return buffer.getBuffer().underlyingResource as GPUBuffer;
}

export function createComputeBuffer(
  device: GPUDevice,
  bytes: number,
  label: string,
  usage: GPUBufferUsageFlags = GPU_BUFFER_USE.STORAGE,
): GPUBuffer {
  return device.createBuffer({
    label,
    size: bytes,
    usage: usage | GPU_BUFFER_USE.COPY_DST | GPU_BUFFER_USE.COPY_SRC,
  });
}

export function createComputePipeline(
  device: GPUDevice,
  label: string,
  code: string,
): GPUComputePipeline {
  return device.createComputePipeline({
    label,
    layout: 'auto',
    compute: { module: device.createShaderModule({ label, code }), entryPoint: 'main' },
  });
}

export function bindBuffers(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  resources: readonly (GPUBuffer | GPUTextureView)[],
): GPUBindGroup {
  return device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: resources.map((resource, binding) => ({
      binding,
      resource: 'size' in resource ? { buffer: resource } : resource,
    })),
  });
}
