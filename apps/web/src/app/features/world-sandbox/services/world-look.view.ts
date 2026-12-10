import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';

export const WORLD_LOOK = {
  HAZE_DENSITY: 0.0008,
  BLOOM_THRESHOLD: 0.92,
  BLOOM_WEIGHT: 0.18,
  BLOOM_KERNEL: 48,
  BLOOM_SCALE: 0.5,
  EXPOSURE: 1,
  CONTRAST: 1.18,
  VIGNETTE_WEIGHT: 1.2,
  SATURATION: 12,
  SHADOW_HUE: 220,
  SHADOW_DENSITY: 25,
  SHADOW_SATURATION: 30,
  HIGHLIGHT_HUE: 45,
  HIGHLIGHT_DENSITY: 25,
  HIGHLIGHT_SATURATION: 40,
} as const;

export interface WorldLook {
  readonly dispose: () => void;
}

const NO_LOOK: WorldLook = { dispose: () => undefined };

export function applyWorldHaze(scene: Scene, tier: HardwareTier): void {
  if (tier === 'lite') return;
  scene.fogMode = Scene.FOGMODE_EXP;
  scene.fogDensity = WORLD_LOOK.HAZE_DENSITY;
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
  if (tier === 'lite') return NO_LOOK;
  const look = new DefaultRenderingPipeline('world-look', true, scene, [camera]);
  look.fxaaEnabled = true;
  look.bloomEnabled = true;
  look.bloomThreshold = WORLD_LOOK.BLOOM_THRESHOLD;
  look.bloomWeight = WORLD_LOOK.BLOOM_WEIGHT;
  look.bloomKernel = WORLD_LOOK.BLOOM_KERNEL;
  look.bloomScale = WORLD_LOOK.BLOOM_SCALE;
  look.imageProcessingEnabled = true;
  const processing = look.imageProcessing;
  processing.toneMappingEnabled = true;
  processing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  processing.exposure = WORLD_LOOK.EXPOSURE;
  processing.contrast = WORLD_LOOK.CONTRAST;
  processing.vignetteEnabled = true;
  processing.vignetteWeight = WORLD_LOOK.VIGNETTE_WEIGHT;
  processing.colorCurvesEnabled = true;
  processing.colorCurves = warmCurves();
  return { dispose: () => look.dispose() };
}
