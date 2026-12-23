import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { applyWorldRenderOrder } from './world-render-order.model';

const WORLD_LOOK = {
  MSAA_SAMPLES: { ultra: 4, balanced: 2, lite: 1 },
  EXPOSURE: 1.04,
  CONTRAST: 1.1,
  VIGNETTE_WEIGHT: 0.7,
  SATURATION: 18,
  SHADOW_HUE: 220,
  SHADOW_DENSITY: 25,
  SHADOW_SATURATION: 30,
  HIGHLIGHT_HUE: 45,
  HIGHLIGHT_DENSITY: 32,
  HIGHLIGHT_SATURATION: 40,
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

export function applyWorldLook(scene: Scene, camera: Camera, tier: HardwareTier): WorldLook {
  applyWorldRenderOrder(scene);
  if (tier === 'lite') return NO_LOOK;
  const look = new DefaultRenderingPipeline('world-look', false, scene, [camera]);
  look.samples = WORLD_LOOK.MSAA_SAMPLES[tier];
  look.fxaaEnabled = false;
  look.bloomEnabled = false;
  look.imageProcessingEnabled = true;
  const processing = look.imageProcessing;
  processing.toneMappingEnabled = false;
  processing.exposure = WORLD_LOOK.EXPOSURE;
  processing.contrast = WORLD_LOOK.CONTRAST;
  processing.vignetteEnabled = true;
  processing.vignetteWeight = WORLD_LOOK.VIGNETTE_WEIGHT;
  processing.colorCurvesEnabled = true;
  processing.colorCurves = warmCurves();
  return { dispose: () => look.dispose() };
}
