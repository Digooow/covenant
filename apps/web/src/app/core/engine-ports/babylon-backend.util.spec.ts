import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Tools } from '@babylonjs/core/Misc/tools';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type LoadedWebGpuCompilers,
  type NavigatorWithGraphics,
  type WebGpuModuleLike,
  WEBGPU_BY_DEFAULT,
  createWebGpuEngineCore,
  hasWebGpuSupport,
  isAutomatedBrowser,
  loadWebGpuShaderCompilers,
  readGraphicsBackendChoice,
  resetWebGpuShaderCompilersForTest,
  shouldTryWebGpu,
  withBackendTimeout,
} from './babylon-backend.util';

function fakeNavigator(fields: { gpu?: unknown; webdriver?: boolean }): NavigatorWithGraphics {
  return fields as unknown as NavigatorWithGraphics;
}

const fakeCompilers: LoadedWebGpuCompilers = { glslang: {}, twgsl: {} };

describe('babylon-backend policy helpers', () => {
  it('enables WebGPU by default outside automated browsers when navigator.gpu exists', () => {
    expect(WEBGPU_BY_DEFAULT).toBe(true);
    expect(hasWebGpuSupport(fakeNavigator({ gpu: {} }))).toBe(true);
    expect(hasWebGpuSupport(fakeNavigator({}))).toBe(false);
    expect(isAutomatedBrowser(fakeNavigator({ webdriver: true }))).toBe(true);
    expect(shouldTryWebGpu('auto', fakeNavigator({ gpu: {} }))).toBe(true);
    expect(shouldTryWebGpu('auto', fakeNavigator({}))).toBe(false);
    expect(shouldTryWebGpu('webgl2', fakeNavigator({ gpu: {} }))).toBe(false);
    expect(shouldTryWebGpu('auto', fakeNavigator({ gpu: {}, webdriver: true }))).toBe(false);
    expect(shouldTryWebGpu('webgpu', fakeNavigator({ gpu: {}, webdriver: true }))).toBe(true);
  });

  it('reads ?motor, ?renderer and localStorage safely', () => {
    const store = { getItem: () => 'webgl2' };
    expect(readGraphicsBackendChoice('?motor=WebGPU', store)).toBe('webgpu');
    expect(readGraphicsBackendChoice('?renderer=auto', store)).toBe('auto');
    expect(readGraphicsBackendChoice('', store)).toBe('webgl2');
    const warnSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    try {
      const broken = {
        getItem: () => {
          throw new Error('blocked');
        },
      };
      expect(readGraphicsBackendChoice('', broken)).toBe('auto');
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('rejects promises that exceed the timeout', async () => {
    const never = new Promise<string>(() => undefined);
    await expect(withBackendTimeout(never, 10, 'etapa teste')).rejects.toThrow(
      'etapa teste passou de 10 ms',
    );
  });
});

describe('loadWebGpuShaderCompilers', () => {
  const g = globalThis as unknown as {
    glslang?: (url: string) => Promise<unknown>;
    twgsl?: (url: string) => Promise<unknown>;
  };

  afterEach(() => {
    resetWebGpuShaderCompilersForTest();
    delete g.glslang;
    delete g.twgsl;
    vi.restoreAllMocks();
  });

  it('loads glslang then twgsl once and caches the promise', async () => {
    const loadSpy = vi.spyOn(Tools, 'LoadBabylonScriptAsync').mockImplementation((url) => {
      if (url.includes('glslang')) g.glslang = vi.fn(() => Promise.resolve('glslang-mod'));
      if (url.includes('twgsl')) g.twgsl = vi.fn(() => Promise.resolve('twgsl-mod'));
      return Promise.resolve();
    });
    const first = await loadWebGpuShaderCompilers();
    const second = await loadWebGpuShaderCompilers();
    expect(first).toEqual({ glslang: 'glslang-mod', twgsl: 'twgsl-mod' });
    expect(second).toBe(first);
    expect(loadSpy).toHaveBeenCalledTimes(2);
    expect(loadSpy.mock.calls[0]?.[0]).toContain('glslang');
    expect(loadSpy.mock.calls[1]?.[0]).toContain('twgsl');
  });

  it('clears the cache after a failure so a future mount can retry', async () => {
    const loadSpy = vi
      .spyOn(Tools, 'LoadBabylonScriptAsync')
      .mockRejectedValueOnce(new Error('network'))
      .mockImplementation((url) => {
        if (url.includes('glslang')) g.glslang = vi.fn(() => Promise.resolve('g'));
        if (url.includes('twgsl')) g.twgsl = vi.fn(() => Promise.resolve('t'));
        return Promise.resolve();
      });
    await expect(loadWebGpuShaderCompilers()).rejects.toThrow('network');
    const recovered = await loadWebGpuShaderCompilers();
    expect(recovered).toEqual({ glslang: 'g', twgsl: 't' });
    expect(loadSpy).toHaveBeenCalledTimes(3);
  });
});

describe('createWebGpuEngineCore', () => {
  const canvas = {} as HTMLCanvasElement;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the initialized WebGPU engine and sets tint uniformity option when requested', async () => {
    const nullEngine = new NullEngine();
    const initAsync = vi.fn(() => Promise.resolve());
    const engineProxy = Object.assign(nullEngine, { initAsync });
    const tint = { WebGPUTintWASM: { DisableUniformityAnalysis: false } };
    class FakeWebGpuEngine {
      static readonly IsSupportedAsync = Promise.resolve(true);
      constructor() {
        return engineProxy;
      }
    }
    try {
      const result = await createWebGpuEngineCore(
        canvas,
        {
          antialias: false,
          powerPreference: 'high-performance',
          disableUniformityAnalysis: true,
          doNotHandleContextLost: true,
        },
        {
          loadWebGpuModule: () =>
            Promise.resolve({
              WebGPUEngine: FakeWebGpuEngine as unknown as WebGpuModuleLike['WebGPUEngine'],
            }),
          loadTintModule: () => Promise.resolve(tint),
          loadCompilers: () => Promise.resolve(fakeCompilers),
        },
      );
      expect(result).toBe(engineProxy);
      expect(engineProxy.doNotHandleContextLost).toBe(true);
      expect(tint.WebGPUTintWASM.DisableUniformityAnalysis).toBe(true);
      expect(initAsync).toHaveBeenCalledTimes(1);
    } finally {
      nullEngine.dispose();
    }
  });

  it('returns null without creating an engine when WebGPU is unsupported', async () => {
    const ctorSpy = vi.fn();
    class UnsupportedWebGpuEngine {
      static readonly IsSupportedAsync = Promise.resolve(false);
      constructor() {
        ctorSpy();
      }
    }
    const result = await createWebGpuEngineCore(
      canvas,
      { antialias: false, powerPreference: 'default' },
      {
        loadWebGpuModule: () =>
          Promise.resolve({
            WebGPUEngine: UnsupportedWebGpuEngine as unknown as never,
          }),
        loadCompilers: () => Promise.resolve(fakeCompilers),
      },
    );
    expect(result).toBeNull();
    expect(ctorSpy).not.toHaveBeenCalled();
  });

  it('returns null when IsSupportedAsync rejects or times out', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    class HangingWebGpuEngine {
      static readonly IsSupportedAsync = new Promise<boolean>(() => undefined);
    }
    const result = await createWebGpuEngineCore(
      canvas,
      { antialias: false, powerPreference: 'default', timeoutMs: 10, logTag: 'TestGpu' },
      {
        loadWebGpuModule: () =>
          Promise.resolve({
            WebGPUEngine: HangingWebGpuEngine as unknown as never,
          }),
        loadCompilers: () => Promise.resolve(fakeCompilers),
      },
    );
    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[TestGpu]'));
  });

  it('returns null when shader compiler loading fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    class SupportedWebGpuEngine {
      static readonly IsSupportedAsync = Promise.resolve(true);
    }
    const result = await createWebGpuEngineCore(
      canvas,
      { antialias: false, powerPreference: 'default', logTag: 'CompilerTest' },
      {
        loadWebGpuModule: () =>
          Promise.resolve({
            WebGPUEngine: SupportedWebGpuEngine as unknown as never,
          }),
        loadCompilers: () => Promise.reject(new Error('wasm-failed')),
      },
    );
    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[CompilerTest]'));
  });

  it('disposes the partially created WebGPU engine and returns null when initAsync fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const nullEngine = new NullEngine();
    const disposeSpy = vi.spyOn(nullEngine, 'dispose');
    const engineProxy = Object.assign(nullEngine, {
      initAsync: vi.fn(() => Promise.reject(new Error('adapter-lost'))),
    });
    const seenOptions: (Record<string, unknown> | undefined)[] = [];
    class FailingInitWebGpuEngine {
      static readonly IsSupportedAsync = Promise.resolve(true);
      constructor(_canvas: HTMLCanvasElement, options?: Record<string, unknown>) {
        seenOptions.push(options);
        return engineProxy;
      }
    }
    const result = await createWebGpuEngineCore(
      canvas,
      {
        antialias: true,
        powerPreference: 'high-performance',
        opaqueCanvas: true,
        logTag: 'InitTest',
      },
      {
        loadWebGpuModule: () =>
          Promise.resolve({
            WebGPUEngine: FailingInitWebGpuEngine as unknown as never,
          }),
        loadCompilers: () => Promise.resolve(fakeCompilers),
      },
    );
    expect(result).toBeNull();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[InitTest]'));
    expect(seenOptions[0]).toMatchObject({ antialias: true, premultipliedAlpha: false });
  });
});
