import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { PLANET_CURVATURE } from '../services/world-curvature.model';
import { GPU_CULL, PARAM_AT } from './gpu-visibility.wgsl';
import type { GpuViewpoint } from './gpu-visible-slots.util';

export interface GpuFrameParams {
  readonly view: GpuViewpoint;
  readonly focusX: number;
  readonly focusZ: number;
  /** Em volta do herói (m), o que faz sombra vai também para o mapa de sombras. */
  readonly shadowRadiusM: number;
  readonly objects: number;
  readonly slots: number;
  readonly draws: number;
  /** Quantas cópias cabem no buffer de saída. */
  readonly room: number;
  /** Visão e tamanho do quadro que está na pirâmide, ou nada quando ela ainda não vale. */
  readonly previous: {
    readonly view: Matrix;
    readonly width: number;
    readonly height: number;
    readonly levels: number;
  } | null;
}

/** Escreve o bloco de parâmetros que as contas da placa leem (`Params` em `gpu-cull.wgsl.ts`). */
export function writeFrameParams(out: ArrayBuffer, frame: GpuFrameParams): void {
  const floats = new Float32Array(out, 0, GPU_CULL.PARAM_FLOATS);
  const ints = new Uint32Array(out, 0, GPU_CULL.PARAM_FLOATS);
  const { view, previous } = frame;
  for (const [index, { normal, d }] of view.planes.entries()) {
    floats.set([normal.x, normal.y, normal.z, d], PARAM_AT.PLANES + index * 4);
  }
  floats.set([view.eyeX, view.eyeY, view.eyeZ, view.pxPerMeter], PARAM_AT.EYE);
  floats.set(
    [frame.focusX, frame.focusZ, frame.shadowRadiusM, PLANET_CURVATURE.INV_TWO_RADIUS],
    PARAM_AT.FOCUS,
  );
  ints.set([frame.objects, frame.slots, frame.draws, previous ? 1 : 0], PARAM_AT.SIZES);
  previous?.view.copyToArray(floats, PARAM_AT.PREVIOUS_VIEW);
  const { width = 0, height = 0, levels = 0 } = previous ?? {};
  floats.set([width, height, levels, frame.room], PARAM_AT.PYRAMID);
}
