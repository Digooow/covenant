import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  PLANET_CURVE_GLSL_DROP,
  PLANET_CURVE_GLSL_UNIFORM,
  PLANET_CURVE_UNIFORM,
  updateShaderPlanetCurve,
} from './world-curvature.model';

/**
 * Diagnóstico do chão de longe no PC do jogador (a nuvem não tem placa de vídeo): com
 * `?chaoLonge=1` na barra de endereço, cada anel do chão de longe vira uma cor lisa (sem textura,
 * sem névoa, com a mesma curvatura) e dá para ver no print onde cada um é desenhado. Com `?chaoLonge=2`, além
 * disso, ele é desenhado por cima de tudo, para ver se está escondido atrás de alguma coisa.
 */
export type FarDebugMode = 0 | 1 | 2;

const RING_COLORS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 0],
  [1, 0.4, 0],
];

/** Mesma queda da curvatura do chão de verdade, para o anel ficar onde o chão ficaria. */
const DEBUG_VERTEX = [
  'precision highp float;',
  'attribute vec3 position;',
  'attribute vec3 normal;',
  'uniform mat4 world;',
  'uniform mat4 viewProjection;',
  PLANET_CURVE_GLSL_UNIFORM,
  'varying float vShade;',
  'void main(void) {',
  '  vec4 worldPos = world * vec4(position, 1.0);',
  PLANET_CURVE_GLSL_DROP,
  '  vShade = 0.55 + 0.45 * clamp(normalize(normal).y, 0.0, 1.0);',
  '  gl_Position = viewProjection * worldPos;',
  '}',
].join('\n');

const DEBUG_FRAGMENT = [
  'precision highp float;',
  'uniform vec3 tint;',
  'varying float vShade;',
  'void main(void) {',
  '  gl_FragColor = vec4(tint * vShade, 1.0);',
  '}',
].join('\n');

export function readFarDebugMode(search: string | undefined): FarDebugMode {
  if (!search) return 0;
  const value = new URLSearchParams(search).get('chaoLonge');
  if (value === '2') return 2;
  return value === null ? 0 : 1;
}

export function currentFarDebugMode(): FarDebugMode {
  const location = (globalThis as { location?: { search?: string } }).location;
  return readFarDebugMode(location?.search);
}

export function createFarDebugMaterial(
  scene: Scene,
  ringIndex: number,
  mode: FarDebugMode,
): Material {
  const [r, g, b] = RING_COLORS[ringIndex % RING_COLORS.length] ?? [1, 1, 1];
  const material = new ShaderMaterial(
    `world-far-debug-${ringIndex}`,
    scene,
    { vertexSource: DEBUG_VERTEX, fragmentSource: DEBUG_FRAGMENT },
    {
      attributes: ['position', 'normal'],
      uniforms: ['world', 'viewProjection', PLANET_CURVE_UNIFORM, 'tint'],
    },
  );
  material.setColor3('tint', new Color3(r, g, b));
  material.backFaceCulling = false;
  if (mode === 2) {
    material.depthFunction = Constants.ALWAYS;
    material.disableDepthWrite = true;
  }
  const scratch = new Vector4();
  material.onBindObservable.add(() => updateShaderPlanetCurve(scene, material, scratch));
  return material;
}
