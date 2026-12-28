import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import {
  bindBuffers,
  createComputeBuffer,
  createComputePipeline,
  createSharedBuffer,
  gpuBufferOf,
} from './gpu-buffers.util';
import { ARRANGE_WGSL, CULL_WGSL, EMIT_WGSL, GPU_CULL } from './gpu-cull.wgsl';
import { GPU_BUFFER_USE } from './gpu-flags.model';
import type { GpuModelSpec } from './gpu-level.model';
import { type GpuDrawSource, packDraws, packLevels, packModels } from './gpu-scene-pack.util';
import { GPU_OBJECT } from './gpu-object.model';

const INT_BYTES = 4;
const MATRIX_BYTES = 64;
const CHOICE_BYTES = 8;

export interface GpuSceneTables {
  readonly models: readonly GpuModelSpec[];
  readonly draws: readonly GpuDrawSource[];
  readonly slotCount: number;
}

interface SceneBuffers {
  readonly models: GPUBuffer;
  readonly levels: GPUBuffer;
  readonly draws: GPUBuffer;
  readonly counts: GPUBuffer;
  readonly cursors: GPUBuffer;
  readonly args: StorageBuffer;
}

interface ObjectBuffers {
  readonly objects: GPUBuffer;
  readonly choices: GPUBuffer;
  readonly matrices: StorageBuffer;
}

interface BoundGroups {
  readonly cull: GPUBindGroup;
  readonly arrange: GPUBindGroup;
  readonly emit: GPUBindGroup;
}

/**
 * As contas da placa a cada quadro (doc 41 §2): escolher, arrumar e gravar. Aqui só ficam os
 * buffers e a ordem dos passos; as regras estão em `gpu-cull.wgsl.ts`.
 */
export class GpuCullPass {
  private readonly device: GPUDevice;
  private readonly params: GPUBuffer;
  private readonly cull: GPUComputePipeline;
  private readonly arrange: GPUComputePipeline;
  private readonly emit: GPUComputePipeline;
  private object: ObjectBuffers;
  private scene: SceneBuffers | null = null;
  private groups: BoundGroups | null = null;
  private pyramid: GPUTextureView | null = null;

  constructor(
    private readonly engine: WebGPUEngine,
    private capacity: number,
  ) {
    this.device = engine._device;
    this.params = createComputeBuffer(
      this.device,
      GPU_CULL.PARAM_FLOATS * INT_BYTES,
      'mundo-parametros',
      GPU_BUFFER_USE.UNIFORM,
    );
    this.cull = createComputePipeline(this.device, 'mundo-escolher', CULL_WGSL);
    this.arrange = createComputePipeline(this.device, 'mundo-arrumar', ARRANGE_WGSL);
    this.emit = createComputePipeline(this.device, 'mundo-gravar', EMIT_WGSL);
    this.object = this.createObjectBuffers(capacity);
  }

  get matrices(): StorageBuffer {
    return this.object.matrices;
  }

  get args(): StorageBuffer | null {
    return this.scene?.args ?? null;
  }

  setTables(tables: GpuSceneTables): void {
    this.releaseScene();
    const buckets = tables.slotCount * GPU_CULL.BINS * INT_BYTES;
    this.scene = {
      models: this.tableOf(packModels(tables.models), 'mundo-modelos'),
      levels: this.tableOf(packLevels(tables.models), 'mundo-versoes'),
      draws: this.tableOf(packDraws(tables.draws), 'mundo-malhas'),
      counts: createComputeBuffer(this.device, buckets, 'mundo-contagem'),
      cursors: createComputeBuffer(this.device, buckets, 'mundo-lugares'),
      args: createSharedBuffer(
        this.engine,
        tables.draws.length * GPU_CULL.ARG_INTS * INT_BYTES,
        'indirect',
        'mundo-desenhos',
      ),
    };
    this.groups = null;
  }

  writeObjects(start: number, data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>): void {
    this.device.queue.writeBuffer(this.object.objects, start * GPU_OBJECT.BYTES, data);
  }

  writeModel(index: number, model: number): void {
    const at = index * GPU_OBJECT.BYTES + GPU_OBJECT.MODEL_FIELD * INT_BYTES;
    this.device.queue.writeBuffer(this.object.objects, at, new Uint32Array([model]));
  }

  /** Lista maior: copia o que já estava e troca os buffers (quem lê as matrizes precisa religar). */
  grow(capacity: number): void {
    const old = this.object;
    const encoder = this.device.createCommandEncoder({ label: 'mundo-crescer' });
    this.object = this.createObjectBuffers(capacity);
    encoder.copyBufferToBuffer(
      old.objects,
      0,
      this.object.objects,
      0,
      this.capacity * GPU_OBJECT.BYTES,
    );
    this.device.queue.submit([encoder.finish()]);
    this.capacity = capacity;
    this.groups = null;
    this.releaseObjects(old);
  }

  run(
    encoder: GPUCommandEncoder,
    params: ArrayBuffer,
    objectCount: number,
    pyramid: GPUTextureView,
  ): void {
    const { scene } = this;
    if (!scene) return;
    if (pyramid !== this.pyramid) this.groups = null;
    this.pyramid = pyramid;
    this.groups ??= this.bind(scene, pyramid);
    this.device.queue.writeBuffer(this.params, 0, params);
    encoder.clearBuffer(scene.counts);
    const pass = encoder.beginComputePass({ label: 'mundo-escolha' });
    const groups = Math.ceil(objectCount / GPU_CULL.WORKGROUP);
    pass.setPipeline(this.cull);
    pass.setBindGroup(0, this.groups.cull);
    pass.dispatchWorkgroups(groups);
    pass.setPipeline(this.arrange);
    pass.setBindGroup(0, this.groups.arrange);
    pass.dispatchWorkgroups(1);
    pass.setPipeline(this.emit);
    pass.setBindGroup(0, this.groups.emit);
    pass.dispatchWorkgroups(groups);
    pass.end();
  }

  dispose(): void {
    this.releaseScene();
    this.releaseObjects(this.object);
    this.params.destroy();
  }

  private bind(scene: SceneBuffers, pyramid: GPUTextureView): BoundGroups {
    const { params, device } = this;
    const { objects, choices, matrices } = this.object;
    const { models, levels, counts, cursors, draws, args } = scene;
    return {
      cull: bindBuffers(device, this.cull, [
        params,
        objects,
        models,
        levels,
        counts,
        choices,
        pyramid,
      ]),
      arrange: bindBuffers(device, this.arrange, [
        params,
        counts,
        cursors,
        draws,
        gpuBufferOf(args),
      ]),
      emit: bindBuffers(device, this.emit, [
        params,
        objects,
        choices,
        cursors,
        gpuBufferOf(matrices),
      ]),
    };
  }

  private tableOf(data: Uint32Array<ArrayBuffer>, label: string): GPUBuffer {
    const buffer = createComputeBuffer(this.device, Math.max(data.byteLength, 16), label);
    this.device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }

  private createObjectBuffers(capacity: number): ObjectBuffers {
    return {
      objects: createComputeBuffer(this.device, capacity * GPU_OBJECT.BYTES, 'mundo-objetos'),
      choices: createComputeBuffer(this.device, capacity * CHOICE_BYTES, 'mundo-escolhas'),
      matrices: createSharedBuffer(
        this.engine,
        capacity * MATRIX_BYTES,
        'vertex',
        'mundo-matrizes',
      ),
    };
  }

  private releaseObjects(buffers: ObjectBuffers): void {
    buffers.objects.destroy();
    buffers.choices.destroy();
    buffers.matrices.dispose();
  }

  private releaseScene(): void {
    if (!this.scene) return;
    const { args, ...tables } = this.scene;
    for (const buffer of Object.values(tables)) buffer.destroy();
    args.dispose();
    this.scene = null;
    this.groups = null;
  }
}
