import { describe, expect, it } from 'vitest';
import { GpuCullPass, type GpuSceneTables } from './gpu-cull.pass';
import { CULL_WGSL, EMIT_WGSL } from './gpu-cull.wgsl';
import { fakeGpu } from './gpu-fake.testing';
import { GPU_OBJECT } from './gpu-object.model';
import { ARRANGE_WGSL, GPU_CULL } from './gpu-visibility.wgsl';

const TABLES: GpuSceneTables = {
  slotCount: 2,
  models: [
    {
      levels: [
        { slot: 0, minPx: 50 },
        { slot: 1, minPx: 0 },
      ],
      shadowSlot: null,
      heightM: 10,
      centerY: 5,
      radius: 6,
      maxDistanceM: Number.POSITIVE_INFINITY,
      minPx: 0,
    },
  ],
  draws: [
    { slot: 0, indexCount: 30, firstIndex: 0 },
    { slot: 1, indexCount: 6, firstIndex: 0 },
  ],
};
const PARAMS = new ArrayBuffer(GPU_CULL.PARAM_FLOATS * 4);
const VIEW = {} as GPUTextureView;

describe('GpuCullPass', () => {
  it('três contas por quadro, em grupos de 64 objetos', () => {
    const gpu = fakeGpu();
    const pass = new GpuCullPass(gpu.engine, 1024);
    pass.run(gpu.encoder, PARAMS, { records: 100 }, VIEW);
    expect(gpu.dispatches).toHaveLength(0);
    pass.setTables(TABLES);
    pass.run(gpu.encoder, PARAMS, { records: 100 }, VIEW);
    expect(gpu.dispatches).toEqual([
      [2, 1, 1],
      [1, 1, 1],
      [2, 1, 1],
    ]);
    expect(gpu.shaders).toEqual([CULL_WGSL, ARRANGE_WGSL, EMIT_WGSL]);
    expect(pass.args).not.toBeNull();
  });

  it('escreve objetos e modelos no lugar deles', () => {
    const gpu = fakeGpu();
    const pass = new GpuCullPass(gpu.engine, 1024);
    pass.writeObjects(3, new Uint32Array(8));
    pass.writeModel(3, 7);
    expect(gpu.writes).toEqual([
      { label: 'mundo-objetos', at: 3 * GPU_OBJECT.BYTES, bytes: 32 },
      { label: 'mundo-objetos', at: 3 * GPU_OBJECT.BYTES + 24, bytes: 4 },
    ]);
  });

  it('crescer copia a lista e solta a antiga; sair solta tudo', () => {
    const gpu = fakeGpu();
    const pass = new GpuCullPass(gpu.engine, 1024);
    const before = pass.instances;
    pass.grow(2048);
    expect(gpu.copies).toEqual(['mundo-objetos']);
    expect(pass.instances).not.toBe(before);
    pass.setTables(TABLES);
    pass.setTables(TABLES);
    pass.dispose();
    expect(gpu.destroyed.filter((label) => label === 'mundo-modelos')).toHaveLength(2);
    expect(gpu.destroyed.filter((label) => label === 'mundo-objetos')).toHaveLength(2);
  });
});
