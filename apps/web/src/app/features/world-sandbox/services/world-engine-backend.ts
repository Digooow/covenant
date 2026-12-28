import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { HardwareTier } from '@covenant/shared';
import { createWebGpuEngineCore } from '../../../core/engine-ports/babylon-backend.util';

export {
  type GraphicsBackendChoice as WorldBackendChoice,
  RENDERER_PREFERENCE_STORAGE_KEY,
  WEBGPU_BY_DEFAULT,
  WEBGPU_COMPILER_BASE,
  WEBGPU_PREPARE_TIMEOUT_MS,
  readGraphicsBackendChoice as readWorldBackendChoice,
  shouldTryWebGpu,
} from '../../../core/engine-ports/babylon-backend.util';

export interface WorldEngineSettings {
  readonly antialias: boolean;
  readonly powerPreference: 'high-performance' | 'default';
}

/**
 * `?bordas=0` no endereço desliga o antisserrilhado e `?bordas=4` liga em qualquer nível: serve para
 * medir na placa de vídeo quanto ele custa. O WebGPU só aceita 1 ou 4 amostras por pixel.
 */
export function readEdgeSmoothing(search: string | null | undefined): boolean | null {
  const choice = new URLSearchParams(search ?? '').get('bordas');
  if (choice === '0') return false;
  return choice === '4' ? true : null;
}

export function worldEngineSettings(
  tier: HardwareTier,
  coarsePointer: boolean,
  search: string | null | undefined = globalThis.location?.search,
): WorldEngineSettings {
  return {
    // A tela é o único lugar com antisserrilhado: o `applyWorldLook` roda sem HDR e sem efeitos,
    // então o DefaultRenderingPipeline não cria textura própria e o `samples` dele não age.
    antialias: readEdgeSmoothing(search) ?? tier !== 'lite',
    powerPreference: !coarsePointer && tier !== 'lite' ? 'high-performance' : 'default',
  };
}

/** Cria o motor WebGPU do mundo com timeouts e cleanup, ou devolve `null` para fallback WebGL2. */
export function createWebGpuWorldEngine(
  canvas: HTMLCanvasElement,
  settings: WorldEngineSettings,
): Promise<AbstractEngine | null> {
  return createWebGpuEngineCore(canvas, {
    ...settings,
    // O GLSL do jogo lê texturas dentro de `if` (água, nuvens, terreno); o WGSL recusa isso por
    // regra de uniformidade. O resultado na tela é o mesmo do WebGL2, então fica desligada.
    disableUniformityAnalysis: true,
    // Paridade com WebGL2: a página remonta o mundo inteiro em `onContextLostObservable`.
    doNotHandleContextLost: true,
    // A borda das folhas usa o alfa como cobertura; com a tela opaca ele não mistura a página.
    opaqueCanvas: true,
    logTag: 'WorldEngine',
  });
}
