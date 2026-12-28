import { PLANET_CURVE_GLSL_DROP } from './world-curvature.model';
import { GRASS_LOOK } from './world-grass.material';
import { CARPET_GAIN, glslVec3 } from './world-ground-tone';
import {
  TERRAIN_LAYERS,
  TERRAIN_SPLAT_ATTRIBUTES,
  type TerrainLayer,
} from './world-terrain-layers';
import terrainShaders from './world-terrain-splat-shaders.data.json';

export const TERRAIN_SAMPLER = 'terrainLayers';
export const NOISE_SAMPLER = 'terrainNoiseLut';
export const TILE_UNIFORMS = [
  'terrainTilesA',
  'terrainTilesB',
  'terrainTilesC',
  'terrainTilesD',
] as const;
export const FLOATS_PER_VEC4 = 4;
export const CARPET_UNIFORM = 'terrainCarpet';
export const CLOUD_SHADOW_UNIFORM = 'cloudShadow';

const TERRAIN_CALM = {
  START_M: '22.0',
  END_M: '130.0',
  MAX_SHARE: '0.0',
  MIP_BIAS: '1.5',
} as const;

export const TERRAIN_CARPET = {
  LAYERS: ['grama', 'folhas', 'musgo', 'grama-seca', 'grama-flores', 'terra'],
  DRY_LAYER: 'grama-seca',
  /** Grama no chão é só cor e ruído: a textura pintada (flores e trevos desenhados) não aparece. */
  NEAR_SHARE: 1,
  FAR_SHARE: 1,
  /** Perto da câmera o chão sob a grama escurece suavemente sem criar buracos escuros nem granulado. */
  NEAR_SHADE: 0.88,
  /** Manchas de terra, mato e capim seco valem em qualquer distância (sem faixa). */
  GRASS_TEXTURE_START_M: 0,
  GRASS_TEXTURE_END_M: 0.5,
  SHADE_START_M: 8,
  SHADE_END_M: 36,
  GAIN: CARPET_GAIN,
  DEFAULT_REACH_M: 160,
  REACH_START_SHARE: 0.35,
} as const;

const CARPET_LAYER_INDICES = TERRAIN_CARPET.LAYERS.map((layer) => TERRAIN_LAYERS.indexOf(layer));
const DRY_LAYER_INDEX = TERRAIN_LAYERS.indexOf(TERRAIN_CARPET.DRY_LAYER);

function fillTokens(lines: readonly string[], tokens: Readonly<Record<string, string>>): string {
  let glsl = lines.join('\n');
  for (const [token, value] of Object.entries(tokens)) glsl = glsl.replaceAll(token, value);
  return glsl;
}

const LAYER_TOKENS: readonly (readonly [string, TerrainLayer])[] = [
  ['__ROCK_LAYER__', 'rocha'],
  ['__PEDRAS_LAYER__', 'chao-pedras'],
  ['__CASCALHO_LAYER__', 'cascalho'],
  ['__TERRA_LAYER__', 'terra'],
  ['__RACHADA_LAYER__', 'terra-rachada'],
  ['__LAMA_LAYER__', 'lama'],
  ['__CAMINHO_LAYER__', 'caminho'],
  ['__AREIA_LAYER__', 'areia'],
];

export const TERRAIN_VERTEX_CODE: Record<string, string> = {
  CUSTOM_VERTEX_DEFINITIONS: [
    ...TERRAIN_SPLAT_ATTRIBUTES.map(
      ({ name, varying }) => `attribute vec4 ${name};\nvarying vec4 ${varying};`,
    ),
    'varying vec3 vTerrainFlatPos;',
  ].join('\n'),
  CUSTOM_VERTEX_UPDATE_WORLDPOS: `vTerrainFlatPos = worldPos.xyz;\n${PLANET_CURVE_GLSL_DROP}`,
  CUSTOM_VERTEX_MAIN_END: TERRAIN_SPLAT_ATTRIBUTES.map(
    ({ name, varying }) => `${varying} = ${name};`,
  ).join('\n'),
};

const ALU_TERRAIN_VALUE = [
  'float terrainValue(vec2 q) {',
  '  vec2 i = floor(q);',
  '  vec2 f = fract(q);',
  '  f = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), f.x),',
  '    mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), f.x), f.y);',
  '}',
].join('\n');

const LUT_TERRAIN_VALUE = [
  'float terrainValue(vec2 q) {',
  '  vec2 i = floor(q);',
  '  vec2 f = q - i;',
  '  f = f * f * (3.0 - 2.0 * f);',
  '  return texture(__NOISE_SAMPLER__, (i + f + 0.5) * (1.0 / 256.0)).r;',
  '}',
].join('\n');

/**
 * Troca `terrainValue` por lookup C1 na LUT 2D apenas no terreno (`world-ground-tone.ts` segue
 * extraindo a versão ALU de `world-terrain-splat-shaders.data.json` para a grama sem sampler extra).
 */
function withTerrainNoiseLut(rawDefs: string): string {
  const withSampler = rawDefs.replace(
    'uniform highp sampler2DArray __SAMPLER__;',
    'uniform highp sampler2DArray __SAMPLER__;\nuniform sampler2D __NOISE_SAMPLER__;',
  );
  if (!withSampler.includes(ALU_TERRAIN_VALUE)) {
    throw new Error(
      'Função terrainValue(vec2 q) ausente em world-terrain-splat-shaders.data.json.',
    );
  }
  return withSampler.replace(ALU_TERRAIN_VALUE, LUT_TERRAIN_VALUE);
}

export const TERRAIN_FRAGMENT_CODE: Record<string, string> = {
  CUSTOM_FRAGMENT_DEFINITIONS: fillTokens(
    [withTerrainNoiseLut(terrainShaders.fragmentDefinitions.join('\n'))],
    {
      __VARYINGS__: TERRAIN_SPLAT_ATTRIBUTES.map(({ varying }) => `varying vec4 ${varying};`).join(
        '\n',
      ),
      __SAMPLER__: TERRAIN_SAMPLER,
      __NOISE_SAMPLER__: NOISE_SAMPLER,
      __CALM_MIP__: TERRAIN_CALM.MIP_BIAS,
      __GRASS_BASE__: glslVec3(GRASS_LOOK.BASE),
      __GRASS_TIP__: glslVec3(GRASS_LOOK.TIP),
      __CARPET_UNIFORM__: CARPET_UNIFORM,
      ...Object.fromEntries(
        LAYER_TOKENS.map(([tok, layer]) => [tok, String(TERRAIN_LAYERS.indexOf(layer))]),
      ),
    },
  ),
  CUSTOM_FRAGMENT_UPDATE_DIFFUSE: fillTokens(terrainShaders.fragmentDiffuse, {
    __LAYER_COUNT__: String(TERRAIN_LAYERS.length),
    __ROCK_LAYER__: String(TERRAIN_LAYERS.indexOf('rocha')),
    __WEIGHT_ASSIGN__: TERRAIN_SPLAT_ATTRIBUTES.flatMap(({ varying }, group) =>
      ['x', 'y', 'z', 'w'].map(
        (lane, index) =>
          `terrainWeights[${1 + group * FLOATS_PER_VEC4 + index}] = ${varying}Edge.${lane};`,
      ),
    ).join('\n'),
    __CARPET_SUM__: CARPET_LAYER_INDICES.map((index) => `terrainWeights[${index}]`).join(' + '),
    __DRY_LAYER__: String(DRY_LAYER_INDEX),
    __CARPET_UNIFORM__: CARPET_UNIFORM,
    __REACH_START__: TERRAIN_CARPET.REACH_START_SHARE.toFixed(2),
    __SHADE_START__: TERRAIN_CARPET.SHADE_START_M.toFixed(1),
    __SHADE_END__: TERRAIN_CARPET.SHADE_END_M.toFixed(1),
    __NEAR_SHADE__: TERRAIN_CARPET.NEAR_SHADE.toFixed(2),
    __GRASS_TEXTURE_START__: TERRAIN_CARPET.GRASS_TEXTURE_START_M.toFixed(1),
    __GRASS_TEXTURE_END__: TERRAIN_CARPET.GRASS_TEXTURE_END_M.toFixed(1),
    __CALM_START__: TERRAIN_CALM.START_M,
    __CALM_END__: TERRAIN_CALM.END_M,
    __CALM_MAX__: TERRAIN_CALM.MAX_SHARE,
    __CLOUD_SHADOW_UNIFORM__: CLOUD_SHADOW_UNIFORM,
  }),
};
