import { describe, expect, it } from 'vitest';
import { GrowableFloat32 } from './world-float-buffer.util';

describe('GrowableFloat32', () => {
  it('returns an empty exact Float32Array when nothing was written', () => {
    const buf = new GrowableFloat32();
    expect(buf).toHaveLength(0);
    expect(buf.toExactFloat32Array()).toHaveLength(0);
  });

  it('grows automatically and returns exact-sized buffers for push4 and pushTransformY', () => {
    const buf = new GrowableFloat32(4);
    for (let i = 0; i < 20; i += 1) {
      buf.push4(i, i + 1, i + 2, i + 3);
    }
    buf.pushTransformY(10, 20, 30, 1, 0, 2, 3);
    const out = buf.toExactFloat32Array();
    expect(out).toHaveLength(20 * 4 + 16);
    expect(out[0]).toBe(0);
    expect(out[79]).toBe(22);
    expect(Array.from(out.slice(80), (v) => (v === 0 ? 0 : v))).toEqual([
      2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 2, 0, 10, 20, 30, 1,
    ]);
  });
});
