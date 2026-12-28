import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gpuWorldEngine } from './gpu-world-switch.util';

const engine = (isWebGPU: boolean, enabledExtensions: readonly string[] = []) =>
  ({ isWebGPU, enabledExtensions }) as unknown as AbstractEngine;

describe('gpuWorldEngine', () => {
  afterEach(() => vi.restoreAllMocks());

  it('nasce desligado', () => {
    expect(gpuWorldEngine(engine(true, ['indirect-first-instance']))).toBeNull();
  });

  it('liga no WebGPU com a função que a lista precisa', () => {
    const gpu = engine(true, ['indirect-first-instance']);
    expect(gpuWorldEngine(gpu, true)).toBe(gpu);
  });

  it('sem WebGPU ou sem a função, avisa e segue o desenho de sempre', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(gpuWorldEngine(engine(false), true)).toBeNull();
    expect(gpuWorldEngine(engine(true), true)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
