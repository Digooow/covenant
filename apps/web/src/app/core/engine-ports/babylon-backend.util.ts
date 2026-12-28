import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Tools } from '@babylonjs/core/Misc/tools';

/**
 * Política unificada de motor gráfico do Covenant (`/mundo/explorar` e Estúdio `/personagem`):
 * WebGPU por padrão em navegadores reais com `navigator.gpu` e fallback automático para WebGL2
 * quando o adaptador, os conversores GLSL → WGSL ou `initAsync` falham ou estouram o tempo.
 * `?motor=webgl2` (ou `?renderer=webgl2`) força WebGL2 para testes A/B, e navegadores
 * automatizados (`webdriver`) ficam em WebGL2 para estabilidade do CI/SwiftShader.
 */
export type GraphicsBackendChoice = 'auto' | 'webgpu' | 'webgl2';

/** WebGPU ativado por padrão em navegadores reais com `navigator.gpu` (fallback ao WebGL2). */
export const WEBGPU_BY_DEFAULT = true;

/** Chave opcional em `localStorage` para fixar o motor durante testes A/B. */
export const RENDERER_PREFERENCE_STORAGE_KEY = 'covenant_renderer_pref';

/** Conversores GLSL → WGSL auto-hospedados a partir de `@babylonjs/core/assets` (zero CDN). */
export const WEBGPU_COMPILER_BASE = '/assets/babylon-webgpu';

/** Tempo máximo para cada etapa de preparação/inicialização do WebGPU antes de cair no WebGL2. */
export const WEBGPU_PREPARE_TIMEOUT_MS = 20_000;

export interface NavigatorWithGraphics {
  readonly gpu?: unknown;
  readonly webdriver?: boolean;
}

type CompilerFactory = (wasmUrl: string) => Promise<unknown>;

interface CompilerGlobals {
  glslang?: CompilerFactory;
  twgsl?: CompilerFactory;
}

export interface LoadedWebGpuCompilers {
  readonly glslang: unknown;
  readonly twgsl: unknown;
}

export interface WebGpuEngineCoreOptions {
  readonly antialias: boolean;
  readonly powerPreference: 'high-performance' | 'default';
  readonly disableUniformityAnalysis?: boolean;
  readonly doNotHandleContextLost?: boolean;
  /** Ignora o alfa do quadro ao compor a página (o canvas nunca fica translúcido). */
  readonly opaqueCanvas?: boolean;
  readonly timeoutMs?: number;
  readonly logTag?: string;
}

export interface WebGpuModuleLike {
  readonly WebGPUEngine: {
    readonly IsSupportedAsync: Promise<boolean>;
    new (
      canvas: HTMLCanvasElement,
      options?: Record<string, unknown>,
    ): Pick<WebGPUEngine, 'initAsync' | 'dispose'> & AbstractEngine;
  };
}

export interface WebGpuTintModuleLike {
  readonly WebGPUTintWASM: { DisableUniformityAnalysis: boolean };
}

export interface WebGpuEngineCoreDeps {
  readonly loadWebGpuModule?: () => Promise<WebGpuModuleLike>;
  readonly loadTintModule?: () => Promise<WebGpuTintModuleLike>;
  readonly loadCompilers?: () => Promise<LoadedWebGpuCompilers>;
}

/** Navegador controlado por teste (Playwright no CI, sem placa de vídeo). */
export function isAutomatedBrowser(nav: { readonly webdriver?: boolean } | undefined): boolean {
  return nav?.webdriver === true;
}

export function hasWebGpuSupport(nav?: NavigatorWithGraphics): boolean {
  return Boolean(nav?.gpu);
}

export function hasGraphicsSupport(
  webgl2Supported: boolean,
  nav: NavigatorWithGraphics | undefined = globalThis.navigator,
): boolean {
  return webgl2Supported || hasWebGpuSupport(nav);
}

function parseBackendChoice(value: string | null | undefined): GraphicsBackendChoice | null {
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
    console.debug(`[GraphicsBackend] Preferência de renderer indisponível (${reason}).`);
    return null;
  }
}

export function readGraphicsBackendChoice(
  search: string | undefined,
  storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null,
): GraphicsBackendChoice {
  const params = new URLSearchParams(search ?? '');
  const fromQuery =
    parseBackendChoice(params.get('motor')) ?? parseBackendChoice(params.get('renderer'));
  if (fromQuery) return fromQuery;
  return parseBackendChoice(readStoredBackendChoice(storage)) ?? 'auto';
}

/** WebGPU quando pedido (ou ligado por padrão), com `navigator.gpu`, fora do navegador dos testes. */
export function shouldTryWebGpu(
  choice: GraphicsBackendChoice,
  nav: NavigatorWithGraphics | undefined,
  byDefault: boolean = WEBGPU_BY_DEFAULT,
): boolean {
  if (choice === 'webgl2' || !nav) return false;
  if (choice === 'auto' && (!byDefault || isAutomatedBrowser(nav))) return false;
  return hasWebGpuSupport(nav);
}

export async function withBackendTimeout<T>(
  work: Promise<T>,
  ms: number,
  what: string,
): Promise<T> {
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

async function startCompiler(name: keyof CompilerGlobals): Promise<unknown> {
  await Tools.LoadBabylonScriptAsync(`${WEBGPU_COMPILER_BASE}/${name}/${name}.js`);
  const factory = (globalThis as CompilerGlobals)[name];
  if (typeof factory !== 'function') {
    throw new TypeError(`conversor de shader ${name} ausente`);
  }
  return factory(`${WEBGPU_COMPILER_BASE}/${name}/${name}.wasm`);
}

let compilersPromise: Promise<LoadedWebGpuCompilers> | null = null;

/**
 * Baixa e inicia os conversores GLSL → WGSL uma única vez por aba (reaproveitados entre
 * `/personagem`, `/mundo/explorar` e remounts). Os dois scripts compartilham o global `Module`,
 * então `glslang` precisa terminar antes de o script do `twgsl` ser carregado.
 */
export function loadWebGpuShaderCompilers(): Promise<LoadedWebGpuCompilers> {
  compilersPromise ??= (async () => {
    const glslang = await startCompiler('glslang');
    const twgsl = await startCompiler('twgsl');
    return { glslang, twgsl };
  })().catch((error: unknown) => {
    compilersPromise = null;
    throw error;
  });
  return compilersPromise;
}

export function resetWebGpuShaderCompilersForTest(): void {
  compilersPromise = null;
}

function instantiateWebGpuEngine(
  WebGPUEngineCtor: WebGpuModuleLike['WebGPUEngine'],
  canvas: HTMLCanvasElement,
  options: WebGpuEngineCoreOptions,
) {
  const engine = new WebGPUEngineCtor(canvas, {
    antialias: options.antialias,
    stencil: false,
    audioEngine: false,
    premultipliedAlpha: options.opaqueCanvas !== true,
    powerPreference:
      options.powerPreference === 'high-performance' ? 'high-performance' : undefined,
    enableAllFeatures: true,
    setMaximumLimits: true,
  });
  if (options.doNotHandleContextLost) engine.doNotHandleContextLost = true;
  return engine;
}

/** Cria o motor WebGPU com timeouts e cleanup determinístico, ou devolve `null` para fallback WebGL2. */
export async function createWebGpuEngineCore(
  canvas: HTMLCanvasElement,
  options: WebGpuEngineCoreOptions,
  deps: WebGpuEngineCoreDeps = {},
): Promise<AbstractEngine | null> {
  const timeoutMs = options.timeoutMs ?? WEBGPU_PREPARE_TIMEOUT_MS;
  const logTag = options.logTag ?? 'GraphicsBackend';
  let engine: (Pick<WebGPUEngine, 'initAsync' | 'dispose'> & AbstractEngine) | null = null;
  try {
    const loadWebGpuModule =
      deps.loadWebGpuModule ?? (() => import('@babylonjs/core/Engines/webgpuEngine'));
    const loadTintModule =
      deps.loadTintModule ?? (() => import('@babylonjs/core/Engines/WebGPU/webgpuTintWASM'));
    const [{ WebGPUEngine }, tintModule] = await Promise.all([
      loadWebGpuModule(),
      options.disableUniformityAnalysis ? loadTintModule() : Promise.resolve(null),
    ]);
    const supported = await withBackendTimeout(
      WebGPUEngine.IsSupportedAsync,
      timeoutMs,
      'verificação de suporte WebGPU',
    );
    if (!supported) return null;
    if (options.disableUniformityAnalysis && tintModule) {
      tintModule.WebGPUTintWASM.DisableUniformityAnalysis = true;
    }
    const compilers = await withBackendTimeout(
      (deps.loadCompilers ?? loadWebGpuShaderCompilers)(),
      timeoutMs,
      'conversores do WebGPU',
    );
    engine = instantiateWebGpuEngine(WebGPUEngine, canvas, options);
    await withBackendTimeout(
      engine.initAsync({ glslang: Promise.resolve(compilers.glslang) }, { twgsl: compilers.twgsl }),
      timeoutMs,
      'inicialização do WebGPU',
    );
    return engine;
  } catch (error) {
    engine?.dispose();
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[${logTag}] WebGPU indisponível, usando WebGL2 (${reason}).`);
    return null;
  }
}
