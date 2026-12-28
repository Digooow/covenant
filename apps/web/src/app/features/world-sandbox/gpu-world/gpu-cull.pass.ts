import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import {
  bindBuffers,
  createComputeBuffer,
  createComputePipeline,
  createSharedBuffer,
  gpuBufferOf,
} from './gpu-buffers.util';
import { CULL_WGSL, EMIT_WGSL } from './gpu-cull.wgsl';
import { GPU_BUFFER_USE } from './gpu-flags.model';
import type { GpuModelSpec } from './gpu-level.model';
import { type GpuDrawSource, packDraws, packLevels, packModels } from './gpu-scene-pack.util';
import { GPU_OBJECT } from './gpu-object.model';
import { ARRANGE_WGSL, GPU_CULL } from './gpu-visibility.wgsl';

const INT_BYTES = 4;

export interface GpuSceneTables {
  readonly models: readonly GpuModelSpec[];
  readonly draws: readonly GpuDrawSource[];
  readonly slotCount: number;
}

/** Uma lista que a placa percorre: o tamanho de cada registro e as contas que o leem. */
export interface GpuCullProgram {
  readonly name: string;
  readonly recordBytes: number;
  readonly choiceBytes: number;
  /** O que sai por cópia visível (a matriz da planta, o próprio registro do tufo). */
  readonly instanceBytes: number;
  /** Quantas cópias cabem na saída, para uma lista de tantos registros. */
  readonly room: (capacity: number) => number;
  /** Percorre só os blocos pedidos (as contas têm o buffer da lista no fim das ligações). */
  readonly usesBlocks: boolean;
  readonly cull: string;
  readonly emit: string;
}

const MATRIX_BYTES = 64;

/** Árvores, plantas e pedras: 32 bytes por objeto e uma matriz por cópia. */
export const SCENERY_PROGRAM: GpuCullProgram = {
  name: 'mundo',
  recordBytes: GPU_OBJECT.BYTES,
  choiceBytes: 8,
  instanceBytes: MATRIX_BYTES,
  room: (capacity) => capacity,
  usesBlocks: false,
  cull: CULL_WGSL,
  emit: EMIT_WGSL,
};

/** O que percorrer neste quadro: tantos registros do começo, ou só os blocos de 64 da lista. */
export interface GpuCullWork {
  readonly records: number;
  readonly blocks?: Uint32Array<ArrayBuffer>;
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
  readonly instances: StorageBuffer;
  readonly blocks: GPUBuffer;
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
    private readonly program: GpuCullProgram = SCENERY_PROGRAM,
  ) {
    this.device = engine._device;
    this.params = createComputeBuffer(
      this.device,
      GPU_CULL.PARAM_FLOATS * INT_BYTES,
      `${program.name}-parametros`,
      GPU_BUFFER_USE.UNIFORM,
    );
    this.cull = createComputePipeline(this.device, `${program.name}-escolher`, program.cull);
    this.arrange = createComputePipeline(this.device, `${program.name}-arrumar`, ARRANGE_WGSL);
    this.emit = createComputePipeline(this.device, `${program.name}-gravar`, program.emit);
    this.object = this.createObjectBuffers(capacity);
  }

  /** As cópias visíveis, na ordem das malhas. */
  get instances(): StorageBuffer {
    return this.object.instances;
  }

  get room(): number {
    return this.program.room(this.capacity);
  }

  get args(): StorageBuffer | null {
    return this.scene?.args ?? null;
  }

  setTables(tables: GpuSceneTables): void {
    this.releaseScene();
    const buckets = tables.slotCount * GPU_CULL.BINS * INT_BYTES;
    this.scene = {
      models: this.tableOf(packModels(tables.models), this.label('modelos')),
      levels: this.tableOf(packLevels(tables.models), this.label('versoes')),
      draws: this.tableOf(packDraws(tables.draws), this.label('malhas')),
      counts: createComputeBuffer(this.device, buckets, this.label('contagem')),
      cursors: createComputeBuffer(this.device, buckets, this.label('lugares')),
      args: createSharedBuffer(
        this.engine,
        tables.draws.length * GPU_CULL.ARG_INTS * INT_BYTES,
        'indirect',
        this.label('desenhos'),
      ),
    };
    this.groups = null;
  }

  writeObjects(start: number, data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>): void {
    this.device.queue.writeBuffer(this.object.objects, start * this.program.recordBytes, data);
  }

  writeModel(index: number, model: number): void {
    const at = index * GPU_OBJECT.BYTES + GPU_OBJECT.MODEL_FIELD * INT_BYTES;
    this.device.queue.writeBuffer(this.object.objects, at, new Uint32Array([model]));
  }

  /** Lista maior: copia o que já estava e troca os buffers (quem lê as matrizes precisa religar). */
  grow(capacity: number): void {
    const old = this.object;
    const encoder = this.device.createCommandEncoder({ label: this.label('crescer') });
    this.object = this.createObjectBuffers(capacity);
    encoder.copyBufferToBuffer(
      old.objects,
      0,
      this.object.objects,
      0,
      this.capacity * this.program.recordBytes,
    );
    this.device.queue.submit([encoder.finish()]);
    this.capacity = capacity;
    this.groups = null;
    this.releaseObjects(old);
  }

  run(
    encoder: GPUCommandEncoder,
    params: ArrayBuffer,
    work: GpuCullWork,
    pyramid: GPUTextureView,
  ): void {
    const { scene } = this;
    if (!scene) return;
    if (pyramid !== this.pyramid) this.groups = null;
    this.pyramid = pyramid;
    this.groups ??= this.bind(scene, pyramid);
    this.device.queue.writeBuffer(this.params, 0, params);
    if (work.blocks) this.device.queue.writeBuffer(this.object.blocks, 0, work.blocks);
    encoder.clearBuffer(scene.counts);
    const pass = encoder.beginComputePass({ label: this.label('escolha') });
    const groups = work.blocks?.length ?? Math.ceil(work.records / GPU_CULL.WORKGROUP);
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
    const { objects, choices, instances, blocks } = this.object;
    const listed = this.program.usesBlocks ? [blocks] : [];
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
        ...listed,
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
        gpuBufferOf(instances),
        ...listed,
      ]),
    };
  }

  private tableOf(data: Uint32Array<ArrayBuffer>, label: string): GPUBuffer {
    const buffer = createComputeBuffer(this.device, Math.max(data.byteLength, 16), label);
    this.device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }

  private createObjectBuffers(capacity: number): ObjectBuffers {
    const { recordBytes, choiceBytes, instanceBytes, room } = this.program;
    const blocks = Math.ceil(capacity / GPU_CULL.WORKGROUP) * INT_BYTES;
    return {
      objects: createComputeBuffer(this.device, capacity * recordBytes, this.label('objetos')),
      choices: createComputeBuffer(this.device, capacity * choiceBytes, this.label('escolhas')),
      blocks: createComputeBuffer(this.device, blocks, this.label('blocos')),
      instances: createSharedBuffer(
        this.engine,
        room(capacity) * instanceBytes,
        'vertex',
        this.label('copias'),
      ),
    };
  }

  private label(part: string): string {
    return `${this.program.name}-${part}`;
  }

  private releaseObjects(buffers: ObjectBuffers): void {
    buffers.objects.destroy();
    buffers.choices.destroy();
    buffers.blocks.destroy();
    buffers.instances.dispose();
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
