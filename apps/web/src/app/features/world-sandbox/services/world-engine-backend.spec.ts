import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import {
  readWorldBackendChoice,
  shouldTryWebGpu,
  worldEngineSettings,
} from './world-engine-backend';
import { createWorldEngineAsync } from './world-mount-lifecycle';

type TestNavigator = Navigator & { readonly gpu?: unknown };

function fakeNavigator(fields: { gpu?: unknown; webdriver?: boolean }): TestNavigator {
  return fields as unknown as TestNavigator;
}

describe('readWorldBackendChoice', () => {
  it('reads ?motor=webgpu and ?motor=webgl2 in any case', () => {
    expect(readWorldBackendChoice('?motor=WebGPU', null)).toBe('webgpu');
    expect(readWorldBackendChoice('?x=1&motor=webgl2', null)).toBe('webgl2');
  });

  it('supports ?renderer alias and localStorage preference fallback', () => {
    const store = { getItem: () => 'webgpu' };
    expect(readWorldBackendChoice('?renderer=webgl2', store)).toBe('webgl2');
    expect(readWorldBackendChoice('?renderer=WebGPU', null)).toBe('webgpu');
    expect(readWorldBackendChoice('', store)).toBe('webgpu');
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readWorldBackendChoice('', broken)).toBe('auto');
  });

  it('falls back to auto for missing or unknown values', () => {
    expect(readWorldBackendChoice('', null)).toBe('auto');
    expect(readWorldBackendChoice(undefined, null)).toBe('auto');
    expect(readWorldBackendChoice('?motor=vulkan', null)).toBe('auto');
  });
});

describe('shouldTryWebGpu', () => {
  it('tries WebGPU by default when navigator.gpu is available and allows opting out', () => {
    expect(shouldTryWebGpu('auto', fakeNavigator({ gpu: {} }))).toBe(true);
    expect(shouldTryWebGpu('webgl2', fakeNavigator({ gpu: {} }))).toBe(false);
    expect(shouldTryWebGpu('webgpu', fakeNavigator({ gpu: {} }))).toBe(true);
  });

  it('respects an explicit false override for WebGL2 default testing', () => {
    expect(shouldTryWebGpu('auto', fakeNavigator({ gpu: {} }), false)).toBe(false);
  });

  it('skips WebGPU without navigator.gpu or when WebGL2 is asked for', () => {
    expect(shouldTryWebGpu('webgpu', fakeNavigator({}))).toBe(false);
    expect(shouldTryWebGpu('webgl2', fakeNavigator({ gpu: {} }), true)).toBe(false);
    expect(shouldTryWebGpu('webgpu', undefined)).toBe(false);
  });

  it('keeps the automated test browser on WebGL2 unless WebGPU is asked for', () => {
    expect(shouldTryWebGpu('auto', fakeNavigator({ gpu: {}, webdriver: true }), true)).toBe(false);
    expect(shouldTryWebGpu('webgpu', fakeNavigator({ gpu: {}, webdriver: true }))).toBe(true);
  });
});

describe('worldEngineSettings', () => {
  it('disables swapchain antialias to avoid double MSAA and uses the fast GPU on desktop tiers only', () => {
    expect(worldEngineSettings('ultra', false)).toEqual({
      antialias: false,
      powerPreference: 'high-performance',
    });
    expect(worldEngineSettings('lite', false)).toEqual({
      antialias: false,
      powerPreference: 'default',
    });
    expect(worldEngineSettings('balanced', true).powerPreference).toBe('default');
  });
});

describe('createWorldEngineAsync', () => {
  const canvas = {} as HTMLCanvasElement;
  const originalNavigator = globalThis.navigator;

  function withNavigator(nav: TestNavigator): void {
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  }

  function webGlCtor(engine: AbstractEngine) {
    const ctor = vi.fn(function () {
      return engine;
    });
    return ctor as unknown as Parameters<typeof createWorldEngineAsync>[2] & typeof ctor;
  }

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
  });

  it('returns the WebGPU engine when it starts', async () => {
    withNavigator(fakeNavigator({ gpu: {} }));
    const gpuEngine = new NullEngine();
    const glEngine = new NullEngine();
    const ctor = webGlCtor(glEngine);
    try {
      const engine = await createWorldEngineAsync(canvas, 'ultra', ctor, false, {
        choice: 'webgpu',
        createWebGpu: () => Promise.resolve(gpuEngine),
      });
      expect(engine).toBe(gpuEngine);
      expect(ctor).not.toHaveBeenCalled();
    } finally {
      gpuEngine.dispose();
      glEngine.dispose();
    }
  });

  it('falls back to WebGL2 when WebGPU is not available', async () => {
    withNavigator(fakeNavigator({ gpu: {} }));
    const glEngine = new NullEngine();
    const ctor = webGlCtor(glEngine);
    try {
      const engine = await createWorldEngineAsync(canvas, 'lite', ctor, false, {
        choice: 'webgpu',
        createWebGpu: () => Promise.resolve(null),
      });
      expect(engine).toBe(glEngine as unknown as Engine);
      expect(ctor).toHaveBeenCalledTimes(1);
    } finally {
      glEngine.dispose();
    }
  });

  it('never tries WebGPU when WebGL2 is asked for', async () => {
    withNavigator(fakeNavigator({ gpu: {} }));
    const glEngine = new NullEngine();
    const createWebGpu = vi.fn(() => Promise.resolve(null));
    try {
      await createWorldEngineAsync(canvas, 'balanced', webGlCtor(glEngine), false, {
        choice: 'webgl2',
        createWebGpu,
      });
      expect(createWebGpu).not.toHaveBeenCalled();
    } finally {
      glEngine.dispose();
    }
  });
});
