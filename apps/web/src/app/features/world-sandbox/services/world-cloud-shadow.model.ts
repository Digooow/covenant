/**
 * Cálculo puro e sem alocações do uniforme `cloudShadow` do terreno (MEL-71).
 * `x/y` = deslocamento do vento no plano XZ (m), `z` = cobertura (0..1), `w` = atenuação solar (0..1).
 */
export interface MutableCloudShadowUniform {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface CloudShadowParams {
  readonly windX: number;
  readonly windZ: number;
  readonly elapsedSec: number;
  readonly coverage: number;
  readonly sunElevation: number;
}

export const CLOUD_SHADOW = {
  /** Abaixo desta cobertura o céu é limpo e o shader pula a sombra de nuvens. */
  MIN_COVERAGE: 0.01,
  /** Elevação solar (0..1 / radianos) a partir da qual a sombra atinge força plena. */
  FULL_SUN_ELEVATION: 0.35,
} as const;

const safeFinite = (value: number): number => (Number.isFinite(value) ? value : 0);

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

function smoothAttenuation(sunElevation: number): number {
  const t = clamp01(sunElevation / CLOUD_SHADOW.FULL_SUN_ELEVATION);
  return t * t * (3 - 2 * t);
}

/**
 * Escreve o estado de sombra de nuvens diretamente em `target` (compatível com Babylon `Vector4`).
 * Quando o céu está limpo (`coverage <= 0.01`) ou é noite (`sunElevation <= 0`), grava `z = 0, w = 0`
 * para que o shader ignore totalmente a avaliação.
 */
export function writeCloudShadowUniform<T extends MutableCloudShadowUniform>(
  target: T,
  params: CloudShadowParams,
): T {
  const coverage = clamp01(params.coverage);
  const sunElevation = safeFinite(params.sunElevation);
  if (coverage <= CLOUD_SHADOW.MIN_COVERAGE || sunElevation <= 0) {
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.w = 0;
    return target;
  }
  const elapsedSec = safeFinite(params.elapsedSec);
  target.x = safeFinite(params.windX) * elapsedSec;
  target.y = safeFinite(params.windZ) * elapsedSec;
  target.z = coverage;
  target.w = smoothAttenuation(sunElevation);
  return target;
}
