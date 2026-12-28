import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { VISTA_ENABLED } from '../vista/vista-mode';
import { bindLeafCoverage } from './world-leaf-coverage.view';
import { applyWorldRenderOrder } from './world-render-order.model';

const WORLD_LOOK = {
  EXPOSURE: 1.06,
  CONTRAST: 1.07,
  VIGNETTE_WEIGHT: 0.3,
  SATURATION: 22,
  SHADOW_HUE: 220,
  SHADOW_DENSITY: 18,
  SHADOW_SATURATION: 24,
  HIGHLIGHT_HUE: 44,
  HIGHLIGHT_DENSITY: 26,
  HIGHLIGHT_SATURATION: 32,
} as const;

export interface WorldLook {
  readonly dispose: () => void;
}

const NO_LOOK: WorldLook = { dispose: () => undefined };

/**
 * Neblina exponencial em todos os níveis: é a única fórmula que os shaders de
 * folhagem e grama também aplicam, então árvores, grama e chão somem juntos
 * no céu (com a linear, o lite deixava as árvores sem neblina nenhuma).
 */
export function applyWorldHaze(scene: Scene, density: number): void {
  if (density <= 0) {
    scene.fogMode = Scene.FOGMODE_NONE;
    scene.fogDensity = 0;
    return;
  }
  scene.fogMode = Scene.FOGMODE_EXP;
  scene.fogDensity = density;
}

function warmCurves(): ColorCurves {
  const curves = new ColorCurves();
  curves.globalSaturation = WORLD_LOOK.SATURATION;
  curves.shadowsHue = WORLD_LOOK.SHADOW_HUE;
  curves.shadowsDensity = WORLD_LOOK.SHADOW_DENSITY;
  curves.shadowsSaturation = WORLD_LOOK.SHADOW_SATURATION;
  curves.highlightsHue = WORLD_LOOK.HIGHLIGHT_HUE;
  curves.highlightsDensity = WORLD_LOOK.HIGHLIGHT_DENSITY;
  curves.highlightsSaturation = WORLD_LOOK.HIGHLIGHT_SATURATION;
  return curves;
}

/** Na vista a cor sai pronta dos shaders: o ajuste de tela só lavaria a paleta. */
function leafCoverageOnly(scene: Scene, look: DefaultRenderingPipeline): WorldLook {
  const coverage = bindLeafCoverage(scene);
  return {
    dispose: () => {
      coverage.dispose();
      look.dispose();
    },
  };
}

/**
 * Cor do mundo aplicada dentro dos materiais: sem HDR, bloom ou FXAA o pipeline não cria passe nem
 * textura, e por isso o `samples` dele não teria efeito. O antisserrilhado é o da própria tela
 * (`worldEngineSettings`).
 */
export function applyWorldLook(scene: Scene, camera: Camera, tier: HardwareTier): WorldLook {
  applyWorldRenderOrder(scene);
  if (tier === 'lite') return NO_LOOK;
  const look = new DefaultRenderingPipeline('world-look', false, scene, [camera]);
  look.fxaaEnabled = false;
  look.bloomEnabled = false;
  look.imageProcessingEnabled = true;
  const processing = look.imageProcessing;
  // ACES sobre pipeline SDR (hdr = false) esmaga sombras para preto e descasa materiais.
  processing.toneMappingEnabled = false;
  if (VISTA_ENABLED) return leafCoverageOnly(scene, look);
  processing.exposure = WORLD_LOOK.EXPOSURE;
  processing.contrast = WORLD_LOOK.CONTRAST;
  processing.vignetteEnabled = true;
  processing.vignetteWeight = WORLD_LOOK.VIGNETTE_WEIGHT;
  processing.colorCurvesEnabled = true;
  processing.colorCurves = warmCurves();
  const coverage = bindLeafCoverage(scene);
  return {
    dispose: () => {
      coverage.dispose();
      look.dispose();
    },
  };
}
