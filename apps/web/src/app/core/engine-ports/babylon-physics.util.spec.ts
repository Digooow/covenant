import type HavokPhysics from '@babylonjs/havok';
import { loadHavokModule } from './babylon-physics.util';

type HavokFactory = typeof HavokPhysics;
type HavokModule = Awaited<ReturnType<HavokFactory>>;

function importerOf(factory: HavokFactory): () => Promise<{ readonly default: HavokFactory }> {
  return () => Promise.resolve({ default: factory });
}

describe('loadHavokModule', () => {
  it('gives up with an error when the WASM never answers, so the world does not hang', async () => {
    vi.useFakeTimers();
    try {
      const hanging = vi.fn<HavokFactory>(() => new Promise(() => undefined));
      const loading = loadHavokModule(importerOf(hanging), 1_000);
      const failed = expect(loading).rejects.toThrow('Havok não carregou em 1 s.');
      await vi.advanceTimersByTimeAsync(1_000);
      await failed;
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears a failed load, then builds the WASM module once for every later scene', async () => {
    const failing = vi.fn<HavokFactory>(() => Promise.reject(new Error('wasm 404')));
    await expect(loadHavokModule(importerOf(failing))).rejects.toThrow('wasm 404');

    const module = {} as HavokModule;
    const working = vi.fn<HavokFactory>(() => Promise.resolve(module));
    const firstScene = await loadHavokModule(importerOf(working));
    const secondScene = await loadHavokModule(importerOf(working));
    const unused = vi.fn<HavokFactory>(() => Promise.resolve({} as HavokModule));
    const thirdScene = await loadHavokModule(importerOf(unused));

    expect(firstScene).toBe(module);
    expect(secondScene).toBe(module);
    expect(thirdScene).toBe(module);
    expect(working).toHaveBeenCalledTimes(1);
    expect(working).toHaveBeenCalledWith({ locateFile: expect.any(Function) });
    expect(unused).not.toHaveBeenCalled();
  });
});
