import { horizonDipRad } from './world-atmosphere-air.model';

/**
 * Céu perto e abaixo do horizonte (pedido do responsável, 26/12): o céu continua para baixo
 * até o fundo do domo com a cor do ar do horizonte, então, quanto mais alto se voa, mais céu
 * aparece atrás da curva do planeta e nunca uma faixa escura. A tabela da vista do céu só é
 * lida a partir de `BLEND_RAD` acima do horizonte; até lá o domo vai da cor do ar do horizonte
 * (a mesma da névoa do chão distante) para a cor da tabela nesse ponto, sem passar por outra.
 */
export const SKY_HORIZON = {
  /** O horizonte do céu fica um tico acima da curva do planeta (rad). */
  LIFT_RAD: 0.003,
  /** Até ~2,3° acima do horizonte, só a cor do ar do horizonte. */
  AIR_HOLD_RAD: 0.04,
  /** A partir de ~17° acima do horizonte, só a tabela do céu. */
  BLEND_RAD: 0.3,
} as const;

export type SkyRgb = readonly [number, number, number];

function glslFloat(value: number): string {
  const text = String(value);
  return /[.e]/.test(text) ? text : `${text}.0`;
}

export function skyHorizonGlslConstants(): string {
  return [
    `const float HORIZON_SKY_LIFT = ${glslFloat(SKY_HORIZON.LIFT_RAD)};`,
    `const float HORIZON_AIR_HOLD_RAD = ${glslFloat(SKY_HORIZON.AIR_HOLD_RAD)};`,
    `const float HORIZON_BLEND_RAD = ${glslFloat(SKY_HORIZON.BLEND_RAD)};`,
  ].join('\n');
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Mesma conta do `skyFragment`, para testes: a cor do domo numa elevação (rad) vista de uma
 * altura, dada a tabela do céu (`lutAt(elevação)`) e a cor do ar no horizonte.
 */
export function skyDomeColorAt(
  elevationRad: number,
  cameraHeightM: number,
  lutAt: (elevationRad: number) => SkyRgb,
  horizonAir: SkyRgb,
): SkyRgb {
  const horizon = horizonDipRad(Math.max(cameraHeightM, 1)) + SKY_HORIZON.LIFT_RAD;
  const floor = horizon + SKY_HORIZON.BLEND_RAD;
  const lut = lutAt(Math.max(elevationRad, floor));
  const air =
    1 - smoothstep(SKY_HORIZON.AIR_HOLD_RAD, SKY_HORIZON.BLEND_RAD, elevationRad - horizon);
  return [0, 1, 2].map((c) => lut[c]! + (horizonAir[c]! - lut[c]!) * air) as unknown as SkyRgb;
}
