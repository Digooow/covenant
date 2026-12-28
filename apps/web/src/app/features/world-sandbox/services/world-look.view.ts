import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { bindLeafCoverage } from './world-leaf-coverage.view';
import { applyWorldRenderOrder } from './world-render-order.model';

const WORLD_LOOK = {
  EXPOSURE: 1.08,
  CONTRAST: 1.12,
  VIGNETTE_WEIGHT: 0.55,
  SATURATION: 8,
  SHADOW_HUE: 225,
  SHADOW_DENSITY: 22,
  SHADOW_SATURATION: 26,
  HIGHLIGHT_HUE: 42,
  HIGHLIGHT_DENSITY: 24,
  HIGHLIGHT_SATURATION: 22,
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
  processing.toneMappingEnabled = true;
  processing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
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
