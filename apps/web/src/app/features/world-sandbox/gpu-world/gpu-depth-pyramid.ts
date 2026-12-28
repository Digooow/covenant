import { bindBuffers, createComputePipeline } from './gpu-buffers.util';
import { PYRAMID_NEXT_WGSL, pyramidFirstWgsl } from './gpu-visibility.wgsl';
import { GPU_TEXTURE_USE } from './gpu-flags.model';

const TILE = 8;

function powerOfTwoAbove(value: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(1, value)));
}

interface PyramidLevel {
  readonly pipeline: GPUComputePipeline;
  readonly group: GPUBindGroup;
  readonly width: number;
  readonly height: number;
}

/**
 * Pirâmide de profundidade do quadro anterior: metade do tamanho a cada nível, sempre com o ponto
 * mais longe. Diz numa leitura se um objeto inteiro está atrás de outra coisa.
 */
export class GpuDepthPyramid {
  readonly view: GPUTextureView;
  readonly levelCount: number;
  private readonly texture: GPUTexture;
  private readonly levels: readonly PyramidLevel[];

  constructor(
    device: GPUDevice,
    source: GPUTexture,
    readonly sourceWidth = source.width,
    readonly sourceHeight = source.height,
  ) {
    // Potência de dois: cada ponto cobre exatamente quatro do nível de baixo.
    const width = powerOfTwoAbove(source.width / 2);
    const height = powerOfTwoAbove(source.height / 2);
    this.levelCount = Math.floor(Math.log2(Math.max(width, height))) + 1;
    this.texture = device.createTexture({
      label: 'mundo-piramide',
      size: [width, height],
      mipLevelCount: this.levelCount,
      format: 'r32float',
      usage: GPU_TEXTURE_USE.SAMPLED | GPU_TEXTURE_USE.STORAGE,
    });
    this.view = this.texture.createView();
    const first = createComputePipeline(
      device,
      'mundo-piramide-base',
      pyramidFirstWgsl(source.sampleCount),
    );
    const next = createComputePipeline(device, 'mundo-piramide-nivel', PYRAMID_NEXT_WGSL);
    const viewOf = (level: number) =>
      this.texture.createView({ baseMipLevel: level, mipLevelCount: 1 });
    this.levels = Array.from({ length: this.levelCount }, (_, level) => {
      const pipeline = level === 0 ? first : next;
      const from = level === 0 ? source.createView({ aspect: 'depth-only' }) : viewOf(level - 1);
      return {
        pipeline,
        group: bindBuffers(device, pipeline, [from, viewOf(level)]),
        width: Math.max(1, width >> level),
        height: Math.max(1, height >> level),
      };
    });
  }

  build(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass({ label: 'mundo-piramide' });
    for (const level of this.levels) {
      pass.setPipeline(level.pipeline);
      pass.setBindGroup(0, level.group);
      pass.dispatchWorkgroups(Math.ceil(level.width / TILE), Math.ceil(level.height / TILE));
    }
    pass.end();
  }

  dispose(): void {
    this.texture.destroy();
  }
}
