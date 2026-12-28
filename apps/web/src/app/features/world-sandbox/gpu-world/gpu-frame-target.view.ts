import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { RenderTargetWrapper } from '@babylonjs/core/Engines/renderTargetWrapper';
import type { WebGPUHardwareTexture } from '@babylonjs/core/Engines/WebGPU/webgpuHardwareTexture';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PassPostProcess } from '@babylonjs/core/PostProcesses/passPostProcess';

const SAMPLES = 4;

interface TargetTexture {
  readonly wrapper: RenderTargetWrapper;
  readonly depth: GPUTexture;
  readonly width: number;
  readonly height: number;
}

/**
 * O mundo é desenhado num alvo próprio, com bordas lisas (4 amostras) e profundidade que as contas
 * da placa conseguem ler; no fim ele é copiado para a tela. A imagem é a mesma.
 */
export class GpuFrameTarget {
  private current: TargetTexture;
  private readonly copy: PassPostProcess;

  constructor(
    private readonly engine: WebGPUEngine,
    private readonly camera: Camera,
  ) {
    this.copy = new PassPostProcess('world-gpu-frame', 1, camera, undefined, engine);
    this.current = this.createTarget(engine.getRenderWidth(true), engine.getRenderHeight(true));
    this.copy.inputTexture = this.current.wrapper;
  }

  /** Acompanha o tamanho da tela; devolve se o alvo mudou (a profundidade anterior não vale mais). */
  fit(): boolean {
    const width = this.engine.getRenderWidth(true);
    const height = this.engine.getRenderHeight(true);
    if (this.current.width === width && this.current.height === height) return false;
    this.current.wrapper.dispose();
    this.current = this.createTarget(width, height);
    this.copy.inputTexture = this.current.wrapper;
    return true;
  }

  get depth(): GPUTexture {
    return this.current.depth;
  }

  dispose(): void {
    this.copy.restoreDefaultInputTexture();
    this.copy.dispose(this.camera);
    this.current.wrapper.dispose();
  }

  private createTarget(width: number, height: number): TargetTexture {
    const wrapper = this.engine.createRenderTargetTexture(
      { width, height },
      {
        generateDepthBuffer: false,
        generateMipMaps: false,
        samples: SAMPLES,
        samplingMode: Texture.NEAREST_SAMPLINGMODE,
        type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
        format: Constants.TEXTUREFORMAT_RGBA,
        label: 'world-gpu-frame',
      },
    );
    const depth = wrapper.createDepthStencilTexture(
      0,
      false,
      false,
      SAMPLES,
      Constants.TEXTUREFORMAT_DEPTH32_FLOAT,
      'world-gpu-depth',
    );
    const texture = (depth._hardwareTexture as WebGPUHardwareTexture | null)?.getMSAATexture(
      SAMPLES,
    );
    if (!texture) throw new Error('Profundidade do quadro indisponível.');
    return { wrapper, depth: texture, width, height };
  }
}
