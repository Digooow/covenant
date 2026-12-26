import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, type Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CLOUD_DECK, type CloudDeck, type HardwareTier, deckThreshold } from '@covenant/shared';
import {
  ATMOSPHERE_FOG_DECLARATIONS,
  ATMOSPHERE_FOG_GLSL,
  ATMOSPHERE_FOG_TOKEN,
  ATMOSPHERE_FOG_UNIFORMS,
} from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP } from './world-curvature.model';
import deckShaders from './world-cloud-deck-shaders.data.json';

/**
 * Peças comuns dos shaders das camadas de nuvem e do véu: o mesmo ruído das manchas da CPU
 * (`@covenant/shared` `world-cloud-deck.ts`), a mesma luz (topo ao sol, base cinza) e a névoa.
 */
export const CLOUD_DECK_SHADER = {
  /** A partir daqui a mancha conta como cheia e vai para a passada opaca. */
  SOLID: 0.9,
  /**
   * A névoa do ar conta só esta parte da distância até a camada: com o ar concentrado do
   * planeta pequeno, a conta inteira lavava as nuvens de poucos quilômetros num azul pálido.
   */
  FOG_REACH: 0.22,
  /**
   * Volume (26/12): passos do pixel dentro da faixa por perfil, extinção da nuvem (1/m), pele
   * macia da superfície (m), alcance máximo do raio (m), quanto a luz do sol some ao descer
   * pela nuvem, passo do relevo (m) e alcance da sombra de um rolo no vizinho (fração da faixa).
   */
  STEPS: { ultra: 28, balanced: 20, lite: 12 } satisfies Record<HardwareTier, number>,
  /** Passos de busca binária da superfície depois do primeiro passo que entra na nuvem. */
  REFINE: 4,
  /** Passo máximo (m) dentro da nuvem, depois da superfície. */
  INNER_M: 70,
  SIGMA: 0.008,
  SKIN_M: 50,
  MARCH_M: 14_000,
  LIGHT_DEPTH: 3.5,
  NORMAL_M: 60,
  SHADOW: 0.5,
} as const;

function glslNumber(value: number): string {
  const text = String(value);
  return /[.e]/.test(text) ? text : `${text}.0`;
}

function deckDefines(tier: HardwareTier): string {
  const rules: readonly (readonly [string, number])[] = [
    ['DECK_EDGE', CLOUD_DECK.EDGE],
    ['DECK_SOLID', CLOUD_DECK_SHADER.SOLID],
    ['DECK_FADE_M', CLOUD_DECK.FADE_M],
    ['DECK_FOG_REACH', CLOUD_DECK_SHADER.FOG_REACH],
    ['DECK_RISE', CLOUD_DECK.RISE],
    ['DECK_CORE', CLOUD_DECK.CORE],
    ['DECK_BASE_FLAT', CLOUD_DECK.BASE_FLAT],
    ['DECK_BILLOW_M', CLOUD_DECK.BILLOW_M],
    ['DECK_BILLOW', CLOUD_DECK.BILLOW],
    ['DECK_WARP_M', CLOUD_DECK.WARP_M],
    ['DECK_WARP_PERIOD_M', CLOUD_DECK.WARP_PERIOD_M],
    ['DECK_SIGMA', CLOUD_DECK_SHADER.SIGMA],
    ['DECK_SKIN_M', CLOUD_DECK_SHADER.SKIN_M],
    ['DECK_INNER_M', CLOUD_DECK_SHADER.INNER_M],
    ['DECK_MARCH_M', CLOUD_DECK_SHADER.MARCH_M],
    ['DECK_LIGHT_DEPTH', CLOUD_DECK_SHADER.LIGHT_DEPTH],
    ['DECK_NORMAL_M', CLOUD_DECK_SHADER.NORMAL_M],
    ['DECK_SHADOW', CLOUD_DECK_SHADER.SHADOW],
  ];
  return [
    `#define DECK_STEPS ${CLOUD_DECK_SHADER.STEPS[tier]}`,
    `#define DECK_REFINE ${CLOUD_DECK_SHADER.REFINE}`,
    `#define DECK_BILLOW_OCTAVES ${CLOUD_DECK.BILLOW_OCTAVES}`,
    ...rules.map(([name, value]) => `#define ${name} ${glslNumber(value)}`),
  ].join('\n');
}

/** Troca as marcas comuns (ruído, luz, névoa) do shader das camadas e do véu. */
export function deckShaderSource(
  lines: readonly string[],
  opaque: boolean,
  tier: HardwareTier,
): string {
  return [
    opaque ? '#define DECK_OPAQUE' : '',
    deckDefines(tier),
    lines
      .join('\n')
      .replace('__DECK_NOISE__', deckShaders.noise.join('\n'))
      .replace('__DECK_LIGHT__', deckShaders.light.join('\n'))
      .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
      .replace('__ATMO_FOG_DECLARATIONS__', ATMOSPHERE_FOG_DECLARATIONS)
      .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP),
  ].join('\n');
}

/** Uniformes de luz e névoa que o céu entrega a cada meio segundo (`applyShaderLight`). */
export const DECK_LIGHT_UNIFORMS = [
  'cameraPos',
  'sunDirection',
  'keyLight',
  'skyTint',
  'flash',
  'cloudDrift',
  'deckShape',
  'deckBand',
  ...ATMOSPHERE_FOG_UNIFORMS,
] as const;

export function prepareDeckLight(material: ShaderMaterial): void {
  material.setVector3('sunDirection', new Vector3(-0.3, -0.8, -0.5));
  material.setColor3('keyLight', Color3.White());
  material.setColor3('skyTint', Color3.White());
  material.setFloat('flash', 0);
}

/** Forma da mancha para o shader: escala do ruído (x, z), limiar da cobertura e opacidade. */
export function deckShapeOf(deck: CloudDeck, target: Vector4): Vector4 {
  const rule = CLOUD_DECK.RULES.find((item) => item.layer === deck.layer);
  const feature = rule?.featureM ?? 1;
  return target.set(
    feature * (rule?.stretch ?? 1),
    feature,
    deckThreshold(deck.coverage),
    deck.opacity,
  );
}
