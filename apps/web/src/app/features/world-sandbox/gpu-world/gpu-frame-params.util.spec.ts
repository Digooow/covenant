import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { GPU_CULL, PARAM_AT } from './gpu-visibility.wgsl';
import { type GpuFrameParams, writeFrameParams } from './gpu-frame-params.util';

const FRAME: GpuFrameParams = {
  view: {
    planes: [new Plane(1, 2, 3, 4), new Plane(5, 6, 7, 8)],
    eyeX: 10,
    eyeY: 11,
    eyeZ: 12,
    pxPerMeter: 13,
  },
  focusX: 20,
  focusZ: 21,
  shadowRadiusM: 60,
  objects: 100,
  slots: 30,
  draws: 40,
  room: 1000,
  previous: null,
};

describe('writeFrameParams', () => {
  it('põe cada campo onde a conta da placa lê', () => {
    const out = new ArrayBuffer(GPU_CULL.PARAM_FLOATS * 4);
    writeFrameParams(out, FRAME);
    const floats = new Float32Array(out);
    const ints = new Uint32Array(out);
    expect([...floats.subarray(0, 8)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...floats.subarray(PARAM_AT.EYE, PARAM_AT.EYE + 4)]).toEqual([10, 11, 12, 13]);
    expect([...floats.subarray(PARAM_AT.FOCUS, PARAM_AT.FOCUS + 3)]).toEqual([20, 21, 60]);
    expect([...ints.subarray(PARAM_AT.SIZES, PARAM_AT.SIZES + 4)]).toEqual([100, 30, 40, 0]);
  });

  it('com quadro anterior, liga a conta do que está tapado', () => {
    const out = new ArrayBuffer(GPU_CULL.PARAM_FLOATS * 4);
    const view = Matrix.Translation(1, 2, 3);
    writeFrameParams(out, { ...FRAME, previous: { view, width: 640, height: 360, levels: 9 } });
    const floats = new Float32Array(out);
    expect(new Uint32Array(out)[PARAM_AT.SIZES + 3]).toBe(1);
    expect([...floats.subarray(PARAM_AT.PREVIOUS_VIEW, PARAM_AT.EYE)]).toEqual([...view.asArray()]);
    expect([...floats.subarray(PARAM_AT.PYRAMID, PARAM_AT.PYRAMID + 4)]).toEqual([
      640, 360, 9, 1000,
    ]);
  });
});
