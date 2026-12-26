import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, type Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CLOUD_DECK, type CloudDeck, deckThreshold } from '@covenant/shared';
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
} as const;

function deckDefines(): string {
  return [
    `#define DECK_EDGE ${CLOUD_DECK.EDGE}`,
    `#define DECK_SOLID ${CLOUD_DECK_SHADER.SOLID}`,
    `#define DECK_FADE_M ${CLOUD_DECK.FADE_M.toFixed(1)}`,
    `#define DECK_FOG_REACH ${CLOUD_DECK_SHADER.FOG_REACH}`,
  ].join('\n');
}

/** Troca as marcas comuns (ruído, luz, névoa) do shader das camadas e do véu. */
export function deckShaderSource(lines: readonly string[], opaque: boolean): string {
  return [
    opaque ? '#define DECK_OPAQUE' : '',
    deckDefines(),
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
