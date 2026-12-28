import type { GpuFrameParams } from './gpu-frame-params.util';

/** O que muda a cada quadro e serve a todas as listas da placa: câmera, herói e quadro anterior. */
export interface GpuFrame extends Pick<
  GpuFrameParams,
  'view' | 'focusX' | 'focusZ' | 'shadowRadiusM' | 'previous'
> {
  readonly cameraPassId: number;
  readonly pyramid: GPUTextureView;
}

/** Uma lista desenhada pela placa: grava as contas do quadro e devolve o que fazer depois do envio. */
export interface GpuFrameLayer {
  readonly encode: (encoder: GPUCommandEncoder, frame: GpuFrame) => () => void;
  readonly totals: { readonly triangles: number };
  readonly dispose: () => void;
}
