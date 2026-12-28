import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { describe, expect, it, vi } from 'vitest';
import { GpuDrawStats, totalsOfArgs } from './gpu-draw-stats';

const ARGS = new Uint32Array([30, 2, 0, 0, 0, 6, 10, 0, 0, 2]);

function setup(map: () => Promise<void> = () => Promise.resolve()) {
  const reader = {
    size: ARGS.byteLength,
    mapAsync: vi.fn(map),
    getMappedRange: () => ARGS.slice().buffer,
    unmap: vi.fn(),
    destroy: vi.fn(),
  };
  const createBuffer = vi.fn(() => reader);
  const encoder = { copyBufferToBuffer: vi.fn() };
  const source = { getBuffer: () => ({ underlyingResource: { size: ARGS.byteLength } }) };
  const stats = new GpuDrawStats({ createBuffer } as unknown as GPUDevice);
  const copy = () =>
    stats.copy(encoder as unknown as GPUCommandEncoder, source as unknown as StorageBuffer);
  return { stats, copy, encoder, reader, createBuffer };
}

describe('GpuDrawStats', () => {
  it('soma cópias e triângulos de todos os desenhos', () => {
    expect(totalsOfArgs(ARGS)).toEqual({ instances: 12, triangles: 40 });
  });

  it('lê depois do envio, sem copiar de novo enquanto espera', async () => {
    const { stats, copy, encoder, createBuffer } = setup();
    expect(stats.totals.triangles).toBe(0);
    const read = copy();
    copy()();
    expect(encoder.copyBufferToBuffer).toHaveBeenCalledTimes(1);
    read();
    await vi.waitFor(() => expect(stats.totals.triangles).toBe(40));
    copy();
    expect(createBuffer).toHaveBeenCalledTimes(1);
  });

  it('se a leitura falha, o jogo segue com o último número', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const { stats, copy, reader } = setup(() => Promise.reject(new Error('perdida')));
    copy()();
    await vi.waitFor(() => expect(debug).toHaveBeenCalled());
    expect(stats.totals.instances).toBe(0);
    stats.dispose();
    expect(reader.destroy).toHaveBeenCalled();
    debug.mockRestore();
  });
});
