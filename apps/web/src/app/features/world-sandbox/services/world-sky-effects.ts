import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout, WorldWeatherAlert } from '@covenant/shared';
import { applyWorldHaze } from './world-look.view';
import { createWorldPrecipitation } from './world-precipitation.view';
import type { SkyLightState } from './world-sky-light.model';
import type { SkyWeatherTarget } from './world-sky-weather.state';
import { createWorldTornadoes } from './world-tornado.view';

/**
 * Efeitos do clima real no chão (MEL-62, ceu-e-clima-real.md §5): chuva, neve, neblina pela
 * visibilidade real, clarão de relâmpago na luz ambiente e funis de tornado por alerta.
 */
export const SKY_EFFECTS = {
  /** Abaixo dessa visibilidade real (m) entra neblina; acima o horizonte fica limpo. */
  FOG_FROM_M: 10_000,
  /** Fração de luz que sobra na distância da visibilidade (2%: definição meteorológica). */
  FOG_CONTRAST: 0.02,
  FOG_DAY_GRAY: [0.72, 0.75, 0.78],
  FOG_NIGHT_GRAY: [0.08, 0.09, 0.12],
  FLASH_FILL: 1.4,
} as const;

/** Densidade da neblina exponencial pela visibilidade (0 com tempo limpo). */
export function fogDensityForVisibility(visibilityM: number): number {
  if (visibilityM >= SKY_EFFECTS.FOG_FROM_M) return 0;
  return -Math.log(SKY_EFFECTS.FOG_CONTRAST) / Math.max(visibilityM, 50);
}

export interface SkyEffectsFrame {
  readonly target: SkyWeatherTarget;
  readonly alerts: readonly WorldWeatherAlert[];
  readonly light: SkyLightState;
  readonly eye: Vector3;
  readonly nowMs: number;
  readonly dtSec: number;
}

export interface WorldSkyEffects {
  readonly update: (frame: SkyEffectsFrame) => void;
}

function cameraRight(scene: Scene, out: Vector3): Vector3 {
  const camera = scene.activeCamera;
  if (!camera) return out.set(1, 0, 0);
  const forward = camera.getDirection(Vector3.Forward());
  return Vector3.CrossToRef(Vector3.Up(), forward, out).normalize();
}

function applyFog(scene: Scene, visibilityM: number, day: number): void {
  const density = fogDensityForVisibility(visibilityM);
  applyWorldHaze(scene, density);
  if (density <= 0) return;
  const [dr, dg, db] = SKY_EFFECTS.FOG_DAY_GRAY;
  const [nr, ng, nb] = SKY_EFFECTS.FOG_NIGHT_GRAY;
  scene.fogColor.set(nr + (dr - nr) * day, ng + (dg - ng) * day, nb + (db - nb) * day);
}

export function createWorldSkyEffects(
  scene: Scene,
  tier: HardwareTier,
  layout: WorldMapLayout,
): WorldSkyEffects {
  const precipitation = createWorldPrecipitation(scene, tier);
  const tornadoes = createWorldTornadoes(scene, layout);
  const right = new Vector3(1, 0, 0);
  let lastVisibility = Number.POSITIVE_INFINITY;
  let lastDay = Number.POSITIVE_INFINITY;
  return {
    update: ({ target, alerts, light, eye, nowMs, dtSec }) => {
      const timeSec = nowMs / 1000;
      const wind = target.wind;
      precipitation.update({
        cameraPos: eye,
        cameraRight: cameraRight(scene, right),
        windX: wind ? wind.dirX * wind.speedMps : 0,
        windZ: wind ? wind.dirZ * wind.speedMps : 0,
        timeSec,
        rainMmH: target.precipitationMmH,
        snowCmH: target.snowfallCmH,
        light: light.day,
      });
      tornadoes.update({ alerts, reference: eye, timeSec, dtSec, light: 0.4 + 0.6 * light.day });
      const fogChanged =
        Math.abs(target.visibilityM - lastVisibility) > 25 || Math.abs(light.day - lastDay) > 0.02;
      if (fogChanged) {
        lastVisibility = target.visibilityM;
        lastDay = light.day;
        applyFog(scene, target.visibilityM, light.day);
      }
      const hemi = scene.getLightByName('world-hemi') as HemisphericLight | null;
      if (hemi) hemi.intensity = light.fillIntensity + target.flash * SKY_EFFECTS.FLASH_FILL;
    },
  };
}
