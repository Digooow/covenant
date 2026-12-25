import {
  ATMOSPHERE_AIR,
  type AirVec3,
  exposeSky,
  horizonDipRad,
  skyRadiance,
} from './world-atmosphere-air.model';
import { PLANET_CURVATURE } from './world-curvature.model';

/**
 * Perspectiva aérea pela atmosfera redonda (MEL-69, doc 38 §6). Cada material calcula quanto
 * ar existe entre a câmera e o ponto (densidade que cai com a altura, integrada na hora) e
 * mistura com a cor do ar no horizonte, a mesma que o céu mostra rente à curva do planeta.
 * As duas cores (lado do sol e lado oposto) saem da conta da CPU poucas vezes por segundo.
 */
export const ATMOSPHERE_FOG = {
  /** Neblina do clima: densidade que cai e^-1 a cada 400 m acima do chão. */
  WEATHER_SCALE_M: 400,
  /** Quão estreita é a faixa quente do lado do sol (expoente). */
  SUN_SHARPNESS: 3,
  /** A cor do ar é lida logo acima da curva do planeta (rad). */
  HORIZON_LIFT_RAD: 0.012,
  /**
   * Quanto o ar limpo pesa na névoa do chão. O planeta tem raio de 60 km, então o horizonte
   * fica ~10 vezes mais perto que na Terra (4,8 km a 189 m de altura, contra 49 km). Com o ar
   * já 3,2 vezes mais denso, multiplicar a distância por 3,2 dá no horizonte a mesma névoa do
   * horizonte da Terra; sem isso o chão perto do horizonte ficava sem névoa e virava uma faixa
   * lisa verde-oliva colada no céu claro. A neblina do clima não muda (vem da visibilidade).
   */
  DISTANCE_SCALE: 3.2,
} as const;

export type FogVec4 = readonly [number, number, number, number];

export interface AtmosphereFogInput {
  readonly cameraHeightM: number;
  readonly sunDir: AirVec3;
  readonly moonDir: AirVec3;
  /** Força do luar no ar (0 sem lua ou de dia). */
  readonly moonPower: number;
  /** Densidade da neblina do clima no chão (1/m, 0 com tempo limpo). */
  readonly weatherDensity: number;
  readonly weatherColor: AirVec3;
}

export interface AtmosphereFogUniforms {
  readonly extR: FogVec4;
  readonly extM: FogVec4;
  readonly inSun: FogVec4;
  readonly inAway: FogVec4;
  readonly sun: FogVec4;
}

function horizonDirection(azimuthRad: number, heightM: number): AirVec3 {
  const elevation = horizonDipRad(heightM) + ATMOSPHERE_FOG.HORIZON_LIFT_RAD;
  const flat = Math.cos(elevation);
  return [flat * Math.sin(azimuthRad), Math.sin(elevation), flat * Math.cos(azimuthRad)];
}

function airColor(heightM: number, dir: AirVec3, input: AtmosphereFogInput): AirVec3 {
  const sun = skyRadiance(heightM, dir, input.sunDir);
  if (input.moonPower <= 0) return exposeSky(sun);
  const moon = skyRadiance(heightM, dir, input.moonDir);
  const p = input.moonPower;
  return exposeSky([sun[0] + moon[0] * p, sun[1] + moon[1] * p, sun[2] + moon[2] * p]);
}

function mixColor(a: AirVec3, b: AirVec3, t: number): FogVec4 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 1];
}

/** Fração da névoa no chão que é do clima (cinza) e não do ar limpo (azulado). */
export function weatherShare(weatherDensity: number): number {
  if (weatherDensity <= 0) return 0;
  const clear =
    ((ATMOSPHERE_AIR.RAYLEIGH_BETA[1] ?? 0) + ATMOSPHERE_AIR.MIE_EXTINCTION) *
    ATMOSPHERE_FOG.DISTANCE_SCALE;
  return weatherDensity / (weatherDensity + clear);
}

/** Cores e coeficientes da névoa para a altura da câmera, o sol, a lua e o clima. */
export function atmosphereFogUniforms(input: AtmosphereFogInput): AtmosphereFogUniforms {
  const height = Math.max(1, input.cameraHeightM);
  const sunAzimuth = Math.atan2(input.sunDir[0], input.sunDir[2]);
  const share = weatherShare(input.weatherDensity);
  const toward = airColor(height, horizonDirection(sunAzimuth, height), input);
  const away = airColor(height, horizonDirection(sunAzimuth + Math.PI, height), input);
  const beta = ATMOSPHERE_AIR.RAYLEIGH_BETA;
  const k = ATMOSPHERE_FOG.DISTANCE_SCALE;
  return {
    extR: [beta[0] * k, beta[1] * k, beta[2] * k, 1 / ATMOSPHERE_AIR.RAYLEIGH_SCALE_M],
    extM: [
      ATMOSPHERE_AIR.MIE_EXTINCTION * k,
      1 / ATMOSPHERE_AIR.MIE_SCALE_M,
      Math.max(0, input.weatherDensity),
      1 / ATMOSPHERE_FOG.WEATHER_SCALE_M,
    ],
    inSun: mixColor(toward, input.weatherColor, share),
    inAway: mixColor(away, input.weatherColor, share),
    sun: [input.sunDir[0], input.sunDir[1], input.sunDir[2], ATMOSPHERE_FOG.SUN_SHARPNESS],
  };
}

/** Posição da câmera e o fator que desfaz a curvatura (`1 / 2R`) para achar a altura real. */
export function atmosphereFogCamera(x: number, y: number, z: number): FogVec4 {
  return [x, y, z, PLANET_CURVATURE.INV_TWO_RADIUS];
}

/** Mesma conta do shader (`atmoFogFlat`), para testes: cor final de um ponto visto da câmera. */
export function atmosphereFogApply(
  color: AirVec3,
  camera: FogVec4,
  point: AirVec3,
  uniforms: AtmosphereFogUniforms,
): AirVec3 {
  const d: AirVec3 = [point[0] - camera[0], point[1] - camera[1], point[2] - camera[2]];
  const dist = Math.hypot(d[0], d[1], d[2]);
  if (dist < 0.5) return color;
  const column = (invH: number): number => fogColumn(camera[1], point[1], invH);
  const { extR, extM, sun, inSun, inAway } = uniforms;
  const gray = extM[0] * column(extM[1]) + extM[2] * column(extM[3]);
  const rayleigh = column(extR[3]);
  const mu = (d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2]) / dist;
  const toward = Math.pow(Math.min(1, Math.max(0, mu * 0.5 + 0.5)), sun[3]);
  const channel = (c: 0 | 1 | 2): number => {
    const keep = Math.exp(-dist * ((extR[c] ?? 0) * rayleigh + gray));
    const inscatter = (inAway[c] ?? 0) + ((inSun[c] ?? 0) - (inAway[c] ?? 0)) * toward;
    return (color[c] ?? 0) * keep + inscatter * (1 - keep);
  };
  return [channel(0), channel(1), channel(2)];
}

/** Densidade média do ar entre duas alturas (1 no nível do mar), como `atmoColumn` no shader. */
export function fogColumn(h0: number, h1: number, invH: number): number {
  if (invH <= 0) return 1;
  const a = Math.exp(-Math.max(h0, 0) * invH);
  const b = Math.exp(-Math.max(h1, 0) * invH);
  const dh = h1 - h0;
  return Math.abs(dh) < 1 ? a : (a - b) / (dh * invH);
}
