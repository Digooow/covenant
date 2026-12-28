import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { vistaTerrainShaders } from '../vista/vista-shaders';
import { createPeriodicNoise2DLut } from './world-cloud-noise-lut.view';
import { SCREEN_LOOK_GLSL } from './world-ground-light';
import { BLADE_MEADOW_GLSL } from './world-meadow-top';
import splatShaders from './world-terrain-splat-shaders.data.json';

const terrainShaders = vistaTerrainShaders(splatShaders);

/**
 * Cor do chão gramado dividida entre o terreno e as lâminas: vista de longe, a lâmina termina com a
 * mesma conta do chão que fica embaixo dela. Assim um vão entre duas lâminas não vira ponto escuro
 * e as faixas de grama (densa perto do herói, rala depois) não desenham um círculo em volta dele.
 */
export const CARPET_GAIN = 0.94;

/**
 * De `MERGE_START_M` a `MERGE_END_M` da câmera a lâmina vai da cor dela para a cor do chão embaixo.
 * A luz, a nuvem e o ajuste de cor da tela vêm depois, iguais aos do chão (`world-ground-light`).
 */
export const GRASS_GROUND_MERGE = {
  /** De 10 a 40 m a lâmina já toma o tom do chão, mas guarda o claro da ponta e o escuro do pé. */
  ANCHOR_START_M: 10,
  ANCHOR_END_M: 40,
  MERGE_START_M: 18,
  MERGE_END_M: 75,
} as const;

/** Textura de ruído que sorteia as manchas do chão: terreno e grama precisam ler a mesma. */
export const NOISE_SAMPLER = 'terrainNoiseLut';

export const NOISE_LUT_VALUE = [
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

/**
 * Tinta do chão gramado em `p`, vista de `dist` metros, antes da luz. `dry` é
 * o peso de `grama-seca` do terreno ali. De longe o terreno quebra a divisa entre os chãos com ruído
 * (`terrainEdge` do grupo C, sal 3.3), e a conta daqui quebra no mesmo lugar.
 */
const GROUND_TONE_AT = [
  'float groundDryAt(float dry, vec2 p, float dist) {',
  '  float amount = smoothstep(30.0, 300.0, dist);',
  '  if (amount * dry * (1.0 - dry) <= 0.0001) return dry;',
  '  float n = terrainValue(p / 18.0 + 3.3) * 0.5 + terrainValue(p / 55.0 + 7.59) * 0.35',
  '    + terrainValue(p / 140.0 + 13.53) * 0.15;',
  '  return mix(dry, clamp((dry - 0.5) * 1.35 + 0.5 + (n - 0.5) * 0.42, 0.0, 1.0), amount);',
  '}',
  'vec3 groundToneAt(vec2 p, float dry, float dist) {',
  '  float gold = groundDryAt(dry, p, dist);',
  '  vec3 at = vec3(p.x, 0.0, p.y);',
  '  vec3 ground = terrainGrassFar(p, terrainCarpetColor(at, gold, dist), dist, 1.0);',
  '  float faded = smoothstep(160.0, 720.0, dist) * 0.07;',
  '  ground = mix(ground, vec3(dot(ground, vec3(0.3333))), faded);',
  '  ground *= terrainLandscape(at, 0.0, dist, vec4(0.0, gold, 0.0, 0.0));',
  '  return max(ground, vec3(0.0));',
  '}',
].join('\n');

const SCENE_NOISE = new WeakMap<Scene, Texture>();

/** Textura de ruído do chão para grama e plantas, uma só por cena (a cena a descarta no fim). */
export function groundNoiseOf(scene: Scene): Texture {
  const noise = SCENE_NOISE.get(scene) ?? createPeriodicNoise2DLut(scene);
  SCENE_NOISE.set(scene, noise);
  return noise;
}

/**
 * Funções do shader do chão que a grama e as plantas reaproveitam, na ordem em que uma usa a outra.
 * A conta vai inteira: perto do herói a grama é densa e cobre o chão, e qualquer mancha que faltasse
 * nela desenhava a borda da faixa densa. Com a textura de ruído cada mancha é uma leitura.
 */
const GROUND_TONE_FUNCTIONS = [
  'float terrainValue(',
  'float terrainDetail(',
  'float terrainGrassSweep(',
  'vec3 terrainGrassPatches(',
  'vec3 terrainGrassFar(',
  'vec3 terrainLandscape(',
  'vec3 terrainCarpetField(',
  'vec3 terrainCarpetColor(',
  'float terrainCloudShadow(',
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
  return `uniform sampler2D ${NOISE_SAMPLER};\n${withNoiseLut(functions)}\n${GROUND_TONE_AT}`
    .replaceAll('__GRASS_BASE__', glslVec3(baseHex))
    .replaceAll('__GRASS_TIP__', glslVec3(tipHex))
    .replaceAll('__CARPET_UNIFORM__.z', CARPET_GAIN.toFixed(2));
}

/** Preenche o shader da grama com as funções do chão e com a faixa em que a lâmina vira chão. */
export function withGroundTone(fragment: string, baseHex: string, tipHex: string): string {
  return fragment
    .replace('__GROUND_TONE_GLSL__', groundToneGlsl(baseHex, tipHex))
    .replace('__SCREEN_LOOK_GLSL__', SCREEN_LOOK_GLSL)
    .replace('__MEADOW_GLSL__', BLADE_MEADOW_GLSL)
    .replace('__ANCHOR_START__', GRASS_GROUND_MERGE.ANCHOR_START_M.toFixed(1))
    .replace('__ANCHOR_END__', GRASS_GROUND_MERGE.ANCHOR_END_M.toFixed(1))
    .replace('__MERGE_START__', GRASS_GROUND_MERGE.MERGE_START_M.toFixed(1))
    .replace('__MERGE_END__', GRASS_GROUND_MERGE.MERGE_END_M.toFixed(1));
}
