import { describe, expect, it, vi } from 'vitest';
import { GPU_OBJECT } from './gpu-object.model';
import { GpuPageStore } from './gpu-page.store';

const object = (x: number, model = 1, scale = 1) => ({ x, y: 0, z: 0, scale, yawRad: 0, model });

function setup(capacity = 8) {
  const writer = { writeObjects: vi.fn(), writeModel: vi.fn(), grow: vi.fn() };
  return { writer, store: new GpuPageStore(writer, capacity) };
}

describe('GpuPageStore', () => {
  it('grava a página com a caixa e os modelos dela', () => {
    const { store, writer } = setup();
    store.put('a', [object(0, 1, 0.5), object(10, 2), object(4, 1, 2)]);
    const [page] = [...store.list()];
    expect(page).toMatchObject({ start: 0, count: 3, centerX: 5, radius: 5, models: [1, 2] });
    expect(store.scales.get(1)).toEqual({ minScale: 0.5, maxScale: 2 });
    expect(writer.writeObjects).toHaveBeenCalledTimes(1);
    expect(store.used).toBe(3);
  });

  it('trocar e tirar uma página esvazia o trecho antigo', () => {
    const { store, writer } = setup();
    store.put('a', [object(0)]);
    store.put('a', []);
    expect([...store.list()]).toHaveLength(0);
    const [, empty] = writer.writeObjects.mock.calls[1] as [number, Uint32Array];
    expect(empty[GPU_OBJECT.MODEL_FIELD]).toBe(GPU_OBJECT.NONE);
    store.remove('nada');
    expect(writer.writeObjects).toHaveBeenCalledTimes(2);
  });

  it('cortar um objeto muda só o modelo dele', () => {
    const { store, writer } = setup();
    store.put('a', [object(0), object(1)]);
    store.put('b', [object(2), object(3)]);
    store.setModel('b', 1, null);
    store.setModel('b', 1, 5);
    store.setModel('b', 9, null);
    expect(writer.writeModel.mock.calls).toEqual([
      [3, GPU_OBJECT.NONE],
      [3, 5],
    ]);
  });

  it('cresce quando não cabe', () => {
    const { store, writer } = setup(2);
    store.put('a', [object(0), object(1)]);
    store.put('b', [object(2), object(3), object(4)]);
    expect(writer.grow).toHaveBeenCalledWith(5);
    expect([...store.list()].at(-1)?.start).toBe(2);
  });
});
