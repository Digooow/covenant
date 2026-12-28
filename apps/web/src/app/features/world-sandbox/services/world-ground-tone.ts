import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { createPeriodicNoise2DLut } from './world-cloud-noise-lut.view';
import terrainShaders from './world-terrain-splat-shaders.data.json';

/**
 * Cor do chão gramado dividida entre o terreno e as lâminas: vista de longe, a lâmina termina com a
 * mesma conta do chão que fica embaixo dela. Assim um vão entre duas lâminas não vira ponto escuro
 * e as faixas de grama (densa perto do herói, rala depois) não desenham um círculo em volta dele.
 */
export const CARPET_GAIN = 0.94;

/** Textura de ruído que sorteia as manchas do chão: terreno e grama precisam ler a mesma. */
export const NOISE_SAMPLER = 'terrainNoiseLut';

const NOISE_LUT_VALUE = [
  'float terrainValue(vec2 q) {',
  '  vec2 i = floor(q);',
  '  vec2 f = q - i;',
  '  f = f * f * (3.0 - 2.0 * f);',
  `  return textureLod(${NOISE_SAMPLER}, (i + f + 0.5) * (1.0 / 256.0), 0.0).r;`,
  '}',
].join('\n');

/** Troca a conta de `terrainValue` por uma leitura da textura de ruído. */
export function withNoiseLut(glsl: string): string {
  const source = functionSource(glsl.split('\n'), 'float terrainValue(');
  return glsl.replace(source, NOISE_LUT_VALUE);
}

const SCENE_NOISE = new WeakMap<Scene, Texture>();

/** Entrega à grama a textura de ruído do chão, uma só por cena (a cena a descarta no fim). */
export function bindGroundTone(scene: Scene, material: ShaderMaterial): void {
  const noise = SCENE_NOISE.get(scene) ?? createPeriodicNoise2DLut(scene);
  SCENE_NOISE.set(scene, noise);
  material.setTexture(NOISE_SAMPLER, noise);
}

/**
 * Funções do shader do chão que a grama reaproveita, na ordem em que uma usa a outra. Só as manchas
 * grandes: o grão fino do chão some de longe e custaria caro em cada pixel de lâmina.
 */
const GROUND_TONE_FUNCTIONS = [
  'float terrainHash(',
  'float terrainValue(',
  'float terrainDetail(',
  'float terrainGrassSweep(',
  'vec3 terrainGrassPatches(',
  'vec3 terrainLandscape(',
  'vec3 terrainCarpetField(',
] as const;

export function glslVec3(hex: string): string {
  const { r, g, b } = Color3.FromHexString(hex);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
}

function functionSource(lines: readonly string[], signature: string): string {
  const start = lines.findIndex((line) => line.startsWith(signature));
  const length = lines.slice(start).indexOf('}') + 1;
  if (start < 0 || length === 0) throw new Error(`Função ${signature}) ausente no shader do chão.`);
  return lines.slice(start, start + length).join('\n');
}

export function groundToneGlsl(baseHex: string, tipHex: string): string {
  const functions = GROUND_TONE_FUNCTIONS.map((signature) =>
    functionSource(terrainShaders.fragmentDefinitions, signature),
  ).join('\n');
  return `uniform sampler2D ${NOISE_SAMPLER};\n${withNoiseLut(functions)}`
    .replaceAll('__GRASS_BASE__', glslVec3(baseHex))
    .replaceAll('__GRASS_TIP__', glslVec3(tipHex))
    .replaceAll('__CARPET_UNIFORM__.z', CARPET_GAIN.toFixed(2));
}

/**
 * De `MERGE_START_M` a `MERGE_END_M` da câmera a lâmina vai da cor dela para a cor do chão embaixo.
 * O terreno passa pela correção de cor da cena e a grama não: a saturação e a luz trazem a conta
 * da grama para a mesma cor na tela.
 */
export const GRASS_GROUND_MERGE = {
  MERGE_START_M: 16,
  MERGE_END_M: 90,
  SATURATION: 1.3,
  LIGHT: 1,
} as const;

/** Preenche o shader da grama com as funções do chão e com a faixa em que a lâmina vira chão. */
export function withGroundTone(fragment: string, baseHex: string, tipHex: string): string {
  return fragment
    .replace('__GROUND_TONE_GLSL__', groundToneGlsl(baseHex, tipHex))
    .replace('__MERGE_START__', GRASS_GROUND_MERGE.MERGE_START_M.toFixed(1))
    .replace('__MERGE_END__', GRASS_GROUND_MERGE.MERGE_END_M.toFixed(1))
    .replace('__GROUND_SATURATION__', GRASS_GROUND_MERGE.SATURATION.toFixed(2))
    .replace('__GROUND_LIGHT__', GRASS_GROUND_MERGE.LIGHT.toFixed(2));
}
