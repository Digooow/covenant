import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Tools } from '@babylonjs/core/Misc/tools';
import type { HardwareTier } from '@covenant/shared';
import { isAutomatedBrowser } from './world-full-detail.model';

/**
 * Motor gráfico do mundo (pedido do Rodrigo, 2026-12-25: "pode colocar o webgpu no covenant").
 * Com plugins de material e estrelas em WGSL nativo e fallback automático ao WebGL2, desktop real
 * com `navigator.gpu` sobe em WebGPU por padrão (`WEBGPU_BY_DEFAULT = true`, MEL-93); `?motor=webgl2`
 * força WebGL2 para testes A/B e navegadores automatizados (`webdriver`) ficam em WebGL2 para
 * estabilidade do CI/SwiftShader.
 */
export type WorldBackendChoice = 'auto' | 'webgpu' | 'webgl2';

/** WebGPU ligado por padrão em navegadores reais com `navigator.gpu` (fallback automático ao WebGL2). */
export const WEBGPU_BY_DEFAULT = true;

/** Chave opcional em `localStorage` para fixar o motor durante testes A/B. */
export const RENDERER_PREFERENCE_STORAGE_KEY = 'covenant_renderer_pref';

/**
 * Os shaders do jogo são GLSL; no WebGPU o Babylon converte cada um para WGSL com o glslang e o
 * twgsl. Os dois vêm do próprio pacote do Babylon (node_modules/@babylonjs/core/assets), copiados
 * no build para cá, porque a política de segurança do site só carrega script do próprio domínio.
 */
export const WEBGPU_COMPILER_BASE = '/assets/babylon-webgpu';

/** Tempo máximo para baixar e iniciar os conversores antes de desistir e usar o WebGL2. */
export const WEBGPU_PREPARE_TIMEOUT_MS = 20_000;

type CompilerFactory = (wasmUrl: string) => Promise<unknown>;

interface CompilerGlobals {
  glslang?: CompilerFactory;
  twgsl?: CompilerFactory;
}

interface LoadedCompilers {
  readonly glslang: unknown;
  readonly twgsl: unknown;
}

export interface WorldEngineSettings {
  readonly antialias: boolean;
  readonly powerPreference: 'high-performance' | 'default';
}

function parseBackendChoice(value: string | null | undefined): WorldBackendChoice | null {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'webgpu' || normalized === 'webgl2' || normalized === 'auto') {
    return normalized;
  }
  return null;
}

function readStoredBackendChoice(storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    return storage?.getItem(RENDERER_PREFERENCE_STORAGE_KEY) ?? null;
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.debug(`[WorldEngine] Preferência de renderer indisponível (${reason}).`);
    return null;
  }
}

export function readWorldBackendChoice(
  search: string | undefined,
  storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null,
): WorldBackendChoice {
  const params = new URLSearchParams(search ?? '');
  const fromQuery =
    parseBackendChoice(params.get('motor')) ?? parseBackendChoice(params.get('renderer'));
  if (fromQuery) return fromQuery;
  return parseBackendChoice(readStoredBackendChoice(storage)) ?? 'auto';
}

/** WebGPU quando pedido (ou ligado por padrão), com `navigator.gpu`, fora do navegador dos testes. */
export function shouldTryWebGpu(
  choice: WorldBackendChoice,
  nav: (Navigator & { readonly gpu?: unknown }) | undefined,
  byDefault: boolean = WEBGPU_BY_DEFAULT,
): boolean {
  if (choice === 'webgl2' || !nav) return false;
  if (choice === 'auto' && (!byDefault || isAutomatedBrowser(nav))) return false;
  return Boolean(nav.gpu);
}

export function worldEngineSettings(
  tier: HardwareTier,
  coarsePointer: boolean,
): WorldEngineSettings {
  return {
    // No balanced/ultra o DefaultRenderingPipeline já aplica MSAA 2x/4x no target próprio (MEL-91).
    antialias: false,
    powerPreference: !coarsePointer && tier !== 'lite' ? 'high-performance' : 'default',
  };
}

async function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} passou de ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Carrega o script de um conversor e já dispara a iniciação dele. */
async function startCompiler(name: keyof CompilerGlobals): Promise<unknown> {
  await Tools.LoadBabylonScriptAsync(`${WEBGPU_COMPILER_BASE}/${name}/${name}.js`);
  const factory = (globalThis as CompilerGlobals)[name];
  if (typeof factory !== 'function') {
    throw new TypeError(`conversor de shader ${name} ausente`);
  }
  return factory(`${WEBGPU_COMPILER_BASE}/${name}/${name}.wasm`);
}

/**
 * Baixa e inicia os conversores GLSL → WGSL antes de criar o motor (sem tocar no canvas). Os dois
 * scripts usam a mesma variável global `Module`: o glslang precisa iniciar antes de o
 * script do twgsl ser carregado, senão ele chama o `Module` do twgsl e a página trava.
 */
async function loadShaderCompilers(): Promise<LoadedCompilers> {
  const glslang = await startCompiler('glslang');
  const twgsl = await startCompiler('twgsl');
  return { glslang, twgsl };
}

/** Cria o motor WebGPU, ou devolve null para o chamador usar o WebGL2. */
export async function createWebGpuWorldEngine(
  canvas: HTMLCanvasElement,
  settings: WorldEngineSettings,
): Promise<AbstractEngine | null> {
  let engine: WebGPUEngine | null = null;
  try {
    const [{ WebGPUEngine }, { WebGPUTintWASM }] = await Promise.all([
      import('@babylonjs/core/Engines/webgpuEngine'),
      import('@babylonjs/core/Engines/WebGPU/webgpuTintWASM'),
    ]);
    if (!(await WebGPUEngine.IsSupportedAsync)) return null;
    // O GLSL do jogo lê texturas dentro de `if` (água, nuvens, terreno); o WGSL recusa isso por
    // regra de uniformidade. O resultado na tela é o mesmo do WebGL2, então fica desligada.
    WebGPUTintWASM.DisableUniformityAnalysis = true;
    const compilers = await withTimeout(
      loadShaderCompilers(),
      WEBGPU_PREPARE_TIMEOUT_MS,
      'conversores do WebGPU',
    );
    engine = new WebGPUEngine(canvas, {
      antialias: settings.antialias,
      stencil: false,
      audioEngine: false,
      powerPreference:
        settings.powerPreference === 'high-performance' ? 'high-performance' : undefined,
      enableAllFeatures: true,
      setMaximumLimits: true,
    });
    await engine.initAsync(
      { glslang: Promise.resolve(compilers.glslang) },
      { twgsl: compilers.twgsl },
    );
    return engine;
  } catch (error) {
    engine?.dispose();
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[WorldEngine] WebGPU indisponível, usando WebGL2 (${reason}).`);
    return null;
  }
}
