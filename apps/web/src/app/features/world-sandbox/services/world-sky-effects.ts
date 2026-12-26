import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout, WorldWeatherAlert } from '@covenant/shared';
import { createWorldPrecipitation } from './world-precipitation.view';
import type { SkyLightState } from './world-sky-light.model';
import type { SkyWeatherTarget } from './world-sky-weather.state';
import { createWorldTornadoes } from './world-tornado.view';
import { weatherFogFor } from './world-weather-fog.model';

/**
 * Efeitos do clima real no chão (MEL-62, ceu-e-clima-real.md §5): chuva, neve, névoa e neblina
 * pela visibilidade real (`world-weather-fog.model.ts`), clarão de relâmpago na luz ambiente e
 * funis de tornado por alerta. A névoa entra na atmosfera redonda (MEL-69) como densidade perto
 * do chão, com a altura que cada fenômeno ocupa.
 */
export const SKY_EFFECTS = {
  FOG_DAY_GRAY: [0.72, 0.75, 0.78],
  FOG_NIGHT_GRAY: [0.08, 0.09, 0.12],
  FLASH_FILL: 1.4,
} as const;

/** Densidade da névoa do clima pela visibilidade (0 com tempo limpo). */
export function fogDensityForVisibility(visibilityM: number): number {
  return weatherFogFor(visibilityM).density;
}

export interface SkyEffectsFrame {
  readonly target: SkyWeatherTarget;
  readonly alerts: readonly WorldWeatherAlert[];
  readonly light: SkyLightState;
  readonly eye: Vector3;
  readonly nowMs: number;
  readonly dtSec: number;
  /** Parte da chuva real que cai aqui: só embaixo de nuvem que chove (MEL-71). Padrão 1. */
  readonly precipitationShare?: number;
}

/** Névoa do clima: densidade no chão (1/m, 0 com tempo limpo), altura e cinza do dia. */
export interface WeatherFog {
  readonly density: number;
  /** Altura em que a densidade cai a 1/e (m): curta na neblina, longa na névoa úmida. */
  readonly scaleM: number;
  readonly color: readonly [number, number, number];
}

export interface WorldSkyEffects {
  readonly update: (frame: SkyEffectsFrame) => void;
  /** Neblina do clima no último quadro, para a névoa da atmosfera. */
  readonly weather: () => WeatherFog;
  readonly dispose: () => void;
}

const FORWARD_AXIS = new Vector3(0, 0, 1);
const UP_AXIS = new Vector3(0, 1, 0);

function cameraRight(scene: Scene, forwardScratch: Vector3, out: Vector3): Vector3 {
  const camera = scene.activeCamera;
  if (!camera) return out.set(1, 0, 0);
  camera.getDirectionToRef(FORWARD_AXIS, forwardScratch);
  return Vector3.CrossToRef(UP_AXIS, forwardScratch, out).normalize();
}

function writeWeatherFogColor(day: number, out: [number, number, number]): void {
  const [dr, dg, db] = SKY_EFFECTS.FOG_DAY_GRAY;
  const [nr, ng, nb] = SKY_EFFECTS.FOG_NIGHT_GRAY;
  out[0] = nr + (dr - nr) * day;
  out[1] = ng + (dg - ng) * day;
  out[2] = nb + (db - nb) * day;
}

function resolveHemiLight(scene: Scene, cached: HemisphericLight | null): HemisphericLight | null {
  if (cached && !cached.isDisposed()) return cached;
  return scene.getLightByName('world-hemi') as HemisphericLight | null;
}

export function createWorldSkyEffects(
  scene: Scene,
  tier: HardwareTier,
  layout: WorldMapLayout,
): WorldSkyEffects {
  const precipitation = createWorldPrecipitation(scene, tier);
  const tornadoes = createWorldTornadoes(scene, layout);
  const forwardScratch = new Vector3(0, 0, 1);
  const right = new Vector3(1, 0, 0);
  const fogColor: [number, number, number] = [0, 0, 0];
  writeWeatherFogColor(1, fogColor);
  const weather: { density: number; scaleM: number; color: [number, number, number] } = {
    density: 0,
    scaleM: weatherFogFor(Number.POSITIVE_INFINITY).scaleM,
    color: fogColor,
  };
  let hemi = resolveHemiLight(scene, null);
  return {
    weather: () => weather,
    update: ({ target, alerts, light, eye, nowMs, dtSec, precipitationShare = 1 }) => {
      const timeSec = nowMs / 1000;
      const wind = target.wind;
      precipitation.update({
        cameraPos: eye,
        cameraRight: cameraRight(scene, forwardScratch, right),
        windX: wind ? wind.dirX * wind.speedMps : 0,
        windZ: wind ? wind.dirZ * wind.speedMps : 0,
        timeSec,
        rainMmH: target.precipitationMmH * precipitationShare,
        snowCmH: target.snowfallCmH * precipitationShare,
        light: light.day,
      });
      tornadoes.update({ alerts, reference: eye, timeSec, dtSec, light: 0.4 + 0.6 * light.day });
      const fog = weatherFogFor(target.visibilityM);
      weather.density = fog.density;
      weather.scaleM = fog.scaleM;
      writeWeatherFogColor(light.day, fogColor);
      hemi = resolveHemiLight(scene, hemi);
      if (hemi) hemi.intensity = light.fillIntensity + target.flash * SKY_EFFECTS.FLASH_FILL;
    },
    dispose: () => {
      precipitation.dispose();
      tornadoes.dispose();
    },
  };
}
