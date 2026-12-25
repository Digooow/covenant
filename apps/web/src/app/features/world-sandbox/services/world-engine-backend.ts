import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { PBRBaseMaterial } from '@babylonjs/core/Materials/PBR/pbrBaseMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Tools } from '@babylonjs/core/Misc/tools';
import type { HardwareTier } from '@covenant/shared';
import { isAutomatedBrowser } from './world-full-detail.model';

/**
 * Motor gráfico do mundo (pedido do Rodrigo, 2026-12-25: "pode colocar o webgpu no covenant").
 * Tenta o WebGPU primeiro; quando o navegador ou a placa não têm, ou algo falha antes de tocar
 * no canvas, cai no WebGL2 de sempre. `?motor=webgl2` ou `?motor=webgpu` na URL força um deles
 * para comparar no PerfHUD.
 */
export type WorldBackendChoice = 'auto' | 'webgpu' | 'webgl2';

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

export function readWorldBackendChoice(search: string | undefined): WorldBackendChoice {
  const motor = new URLSearchParams(search ?? '').get('motor')?.trim().toLowerCase();
  return motor === 'webgpu' || motor === 'webgl2' ? motor : 'auto';
}

/** WebGPU só quando não foi pedido o WebGL2, há `navigator.gpu` e não é o navegador dos testes. */
export function shouldTryWebGpu(
  choice: WorldBackendChoice,
  nav: (Navigator & { readonly gpu?: unknown }) | undefined,
): boolean {
  if (choice === 'webgl2' || !nav) return false;
  if (choice === 'auto' && isAutomatedBrowser(nav)) return false;
  return Boolean(nav.gpu);
}

export function worldEngineSettings(
  tier: HardwareTier,
  coarsePointer: boolean,
): WorldEngineSettings {
  return {
    antialias: tier !== 'lite',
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
    throw new Error(`conversor de shader ${name} ausente`);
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

/**
 * Os plugins de material do mundo (névoa, curvatura, vento, revelação, chão) são GLSL. No WebGPU
 * o Babylon cria os materiais padrão em WGSL e recusa plugin GLSL, então os materiais padrão e os
 * do glTF seguem no GLSL convertido.
 */
function keepMaterialsOnGlsl(): void {
  StandardMaterial.ForceGLSL = true;
  PBRBaseMaterial.ForceGLSL = true;
}

/** Cria o motor WebGPU, ou devolve null para o chamador usar o WebGL2. */
export async function createWebGpuWorldEngine(
  canvas: HTMLCanvasElement,
  settings: WorldEngineSettings,
): Promise<AbstractEngine | null> {
  try {
    const [{ WebGPUEngine }, { WebGPUTintWASM }] = await Promise.all([
      import('@babylonjs/core/Engines/webgpuEngine'),
      import('@babylonjs/core/Engines/WebGPU/webgpuTintWASM'),
    ]);
    if (!(await WebGPUEngine.IsSupportedAsync)) return null;
    // O GLSL do jogo lê texturas dentro de `if` (água, nuvens); o WGSL recusa isso por regra de
    // uniformidade. O resultado na tela é o mesmo do WebGL2, então a checagem fica desligada.
    WebGPUTintWASM.DisableUniformityAnalysis = true;
    const compilers = await withTimeout(
      loadShaderCompilers(),
      WEBGPU_PREPARE_TIMEOUT_MS,
      'conversores do WebGPU',
    );
    const engine = new WebGPUEngine(canvas, {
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
    keepMaterialsOnGlsl();
    return engine;
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn(`[WorldEngine] WebGPU indisponível, usando WebGL2 (${reason}).`);
    return null;
  }
}
