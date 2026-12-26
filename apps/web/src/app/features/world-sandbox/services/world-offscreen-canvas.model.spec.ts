import { describe, expect, it } from 'vitest';
import {
  BRIDGE_INPUT_INTS,
  type BridgeInputState,
  canUseOffscreenRenderWorker,
  decodeWorldInputBits,
  encodeWorldInputBits,
  readBridgeInputBuffer,
  readRenderWorkerOptIn,
  writeBridgeInputBuffer,
} from './world-offscreen-canvas.model';

describe('world-offscreen-canvas.model', () => {
  it('requires explicit opt-in and non-automated browser to enable render worker', () => {
    expect(readRenderWorkerOptIn('')).toBe(false);
    expect(readRenderWorkerOptIn('?renderWorker=1')).toBe(true);
    expect(readRenderWorkerOptIn('?renderWorker=true')).toBe(true);
    expect(
      canUseOffscreenRenderWorker({
        search: '',
        hasOffscreenCanvas: true,
        hasWorker: true,
        hasTransferControl: true,
        navigator: { webdriver: false },
      }),
    ).toBe(false);
    expect(
      canUseOffscreenRenderWorker({
        search: '?renderWorker=1',
        hasOffscreenCanvas: true,
        hasWorker: true,
        hasTransferControl: true,
        navigator: { webdriver: true },
      }),
    ).toBe(false);
    expect(
      canUseOffscreenRenderWorker({
        search: '?renderWorker=1',
        hasOffscreenCanvas: true,
        hasWorker: true,
        hasTransferControl: true,
        navigator: { webdriver: false },
      }),
    ).toBe(true);
  });

  it('round-trips bit-packed input state through the bridge buffer', () => {
    const input: BridgeInputState = {
      forward: 1,
      right: -1,
      jump: true,
      sprint: true,
      superSprint: false,
      dash: true,
      flying: true,
      noclip: false,
      vertical: -1,
    };
    const bits = encodeWorldInputBits(input);
    expect(decodeWorldInputBits(bits)).toEqual(input);

    const view = new Int32Array(new ArrayBuffer(BRIDGE_INPUT_INTS * Int32Array.BYTES_PER_ELEMENT));
    writeBridgeInputBuffer(view, bits, 42, false);
    expect(readBridgeInputBuffer(view, false)).toEqual({ bits, seq: 42 });
  });
});
