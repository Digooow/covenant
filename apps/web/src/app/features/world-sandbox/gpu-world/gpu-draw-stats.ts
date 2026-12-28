import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { gpuBufferOf } from './gpu-buffers.util';
import { GPU_CULL } from './gpu-visibility.wgsl';
import { GPU_BUFFER_USE, GPU_MAP_READ } from './gpu-flags.model';

export interface GpuDrawTotals {
  readonly instances: number;
  readonly triangles: number;
}

const NOTHING: GpuDrawTotals = { instances: 0, triangles: 0 };

export function totalsOfArgs(args: Uint32Array): GpuDrawTotals {
  let instances = 0;
  let indices = 0;
  for (let at = 0; at + 1 < args.length; at += GPU_CULL.ARG_INTS) {
    const copies = args[at + 1] ?? 0;
    instances += copies;
    indices += copies * (args[at] ?? 0);
  }
  return { instances, triangles: indices / 3 };
}

/**
 * Quanto a placa desenhou, lido alguns quadros depois sem parar o jogo: é o que o painel mostra
 * em triângulos, porque na CPU só existem as malhas, sem o número de cópias.
 */
export class GpuDrawStats {
  private latest = NOTHING;
  private reader: GPUBuffer | null = null;
  private busy = false;
  private closed = false;

  constructor(private readonly device: GPUDevice) {}

  get totals(): GpuDrawTotals {
    return this.latest;
  }

  /** Copia os números deste quadro (se a leitura anterior já terminou) e devolve quem lê depois do envio. */
  copy(encoder: GPUCommandEncoder, args: StorageBuffer): () => void {
    if (this.busy) return () => undefined;
    const source = gpuBufferOf(args);
    if (this.reader?.size !== source.size) {
      this.reader?.destroy();
      this.reader = this.device.createBuffer({
        label: 'mundo-leitura',
        size: source.size,
        usage: GPU_BUFFER_USE.COPY_DST | GPU_BUFFER_USE.MAP_READ,
      });
    }
    const { reader } = this;
    encoder.copyBufferToBuffer(source, 0, reader, 0, source.size);
    this.busy = true;
    return () => void this.read(reader);
  }

  dispose(): void {
    this.closed = true;
    this.reader?.destroy();
    this.reader = null;
  }

  private async read(reader: GPUBuffer): Promise<void> {
    try {
      await reader.mapAsync(GPU_MAP_READ);
      this.latest = totalsOfArgs(new Uint32Array(reader.getMappedRange()));
      reader.unmap();
    } catch (error) {
      if (this.closed) return;
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.debug(`[GpuWorld] Contagem de triângulos não lida (${reason}).`);
    } finally {
      this.busy = false;
    }
  }
}
