import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import {
  atmosphereFogCamera,
  atmosphereFogUniforms,
  atmosphereHorizonAverage,
} from './world-atmosphere-fog.model';
import { enableAtmosphereFog, pushAtmosphereFog } from './world-atmosphere-fog.plugin';
import { type AtmosphereLuts, createAtmosphereLuts } from './world-atmosphere-luts.view';
import type { SkyVec3 } from './world-sky-dome.view';
import type { WeatherFog } from './world-sky-effects';
import { tintWaterHorizon } from './world-terrain.mesh';

/**
 * Liga a atmosfera redonda ao céu (MEL-68/MEL-69): a cada quadro a tabela do céu segue a
 * altura da câmera e a névoa recebe a posição dela; poucas vezes por segundo as cores do ar
 * no horizonte são refeitas na CPU e entregues aos materiais.
 */
export interface SkyLightDirs {
  readonly sunDir: SkyVec3;
  readonly moonDir: SkyVec3;
  readonly moonPower: number;
}

export interface SkyAtmosphere {
  readonly luts: AtmosphereLuts;
  readonly follow: (eye: Vector3, dirs: SkyLightDirs) => void;
  readonly refreshAir: (eye: Vector3, dirs: SkyLightDirs, weather: WeatherFog) => void;
  readonly dispose: () => void;
}

export function createSkyAtmosphere(scene: Scene, tier: HardwareTier): SkyAtmosphere {
  const luts = createAtmosphereLuts(scene, tier);
  const fog = enableAtmosphereFog(scene);
  return {
    luts,
    follow: (eye, dirs) => {
      fog.setCamera(atmosphereFogCamera(eye.x, eye.y, eye.z));
      luts.update({
        cameraHeightM: eye.y,
        sunDir: dirs.sunDir,
        moonDir: dirs.moonDir,
        moonPower: dirs.moonPower,
      });
    },
    refreshAir: (eye, dirs, weather) => {
      const uniforms = atmosphereFogUniforms({
        cameraHeightM: eye.y,
        sunDir: dirs.sunDir,
        moonDir: dirs.moonDir,
        moonPower: dirs.moonPower,
        weatherDensity: weather.density,
        weatherColor: weather.color,
      });
      fog.setAir(uniforms);
      pushAtmosphereFog(scene, fog);
      tintWaterHorizon(scene, atmosphereHorizonAverage(uniforms));
    },
    dispose: () => luts.dispose(),
  };
}
