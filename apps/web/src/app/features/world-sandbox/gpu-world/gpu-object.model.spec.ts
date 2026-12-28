import { describe, expect, it } from 'vitest';
import {
  GPU_OBJECT,
  ObjectRangeAllocator,
  createObjectRecords,
  emptyObjectRecords,
  writeObjectRecord,
} from './gpu-object.model';

describe('objeto na lista da placa', () => {
  it('ocupa 32 bytes com lugar, tamanho, giro e modelo inteiro', () => {
    const records = createObjectRecords(2);
    writeObjectRecord(records, 1, { x: 1, y: 2, z: 3, scale: 4, yawRad: Math.PI / 2, model: 7 });
    const at = GPU_OBJECT.FLOATS;
    expect(records.floats.byteLength).toBe(2 * GPU_OBJECT.BYTES);
    expect([...records.floats.subarray(at, at + 4)]).toEqual([1, 2, 3, 4]);
    expect(records.floats[at + 4]).toBeCloseTo(0);
    expect(records.floats[at + 5]).toBeCloseTo(1);
    expect(records.ints[at + GPU_OBJECT.MODEL_FIELD]).toBe(7);
    expect(records.floats[at + 7]).toBeGreaterThanOrEqual(0);
    expect(records.floats[at + 7]).toBeLessThan(1);
  });

  it('lugar vazio não tem modelo', () => {
    expect(emptyObjectRecords(3)[GPU_OBJECT.FLOATS + GPU_OBJECT.MODEL_FIELD]).toBe(GPU_OBJECT.NONE);
  });
});

describe('ObjectRangeAllocator', () => {
  it('reaproveita o trecho solto e junta vizinhos', () => {
    const ranges = new ObjectRangeAllocator(10);
    const [a, b, c] = [ranges.take(3), ranges.take(3), ranges.take(3)];
    expect(ranges.take(2)).toBeNull();
    if (!a || !b || !c) throw new Error('devia caber');
    ranges.release(a);
    ranges.release(b);
    expect(ranges.take(6)).toEqual({ start: 0, count: 6 });
    expect(ranges.used).toBe(9);
  });

  it('o fim usado recua quando a ponta fica livre', () => {
    const ranges = new ObjectRangeAllocator(10);
    const first = ranges.take(4);
    const last = ranges.take(4);
    if (!first || !last) throw new Error('devia caber');
    ranges.release(last);
    expect(ranges.used).toBe(4);
    ranges.release({ start: 0, count: 0 });
    expect(ranges.take(6)).toEqual({ start: 4, count: 6 });
  });

  it('cresce sem perder o que estava em uso', () => {
    const ranges = new ObjectRangeAllocator(4);
    ranges.take(3);
    ranges.grow(8);
    expect(ranges.capacity).toBe(8);
    expect(ranges.take(5)).toEqual({ start: 3, count: 5 });
  });
});
