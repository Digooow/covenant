import vista from './vista-shaders.data.json';
import { VISTA_ENABLED } from './vista-mode';

/** Shader do terreno em linhas, como vem do arquivo de dados. */
export interface TerrainShaderLines {
  readonly fragmentDefinitions: readonly string[];
  readonly fragmentDiffuse: readonly string[];
}

const TERRAIN_FUNCTIONS: readonly (readonly [signature: string, body: readonly string[]])[] = [
  ['vec3 terrainCarpetField(', vista.carpetField],
  ['vec3 terrainGrassFar(', vista.grassFar],
  ['vec3 terrainLandscape(', vista.landscape],
  ['vec3 terrainMountain(', vista.mountain],
  ['float terrainSnow(', vista.snow],
  ['float terrainCloudShadow(', vista.cloudShadow],
];
const FOG_TERMS = 'void atmoFogTerms(';
const FUNCTION_END = '}';
const DIFFUSE_END = '#endif';

/** Troca o corpo de uma função GLSL (que termina num `}` sozinho na linha) pelo da vista. */
export function replaceGlslFunction(
  lines: readonly string[],
  signature: string,
  body: readonly string[],
): readonly string[] {
  const start = lines.findIndex((line) => line.startsWith(signature));
  const length = lines.slice(start).indexOf(FUNCTION_END) + 1;
  if (start < 0 || length === 0) throw new Error(`Função ${signature}) ausente no shader.`);
  return [...lines.slice(0, start), ...body, ...lines.slice(start + length)];
}

/** Chão da vista: mesmas chamadas do shader padrão, com a pintura e o relevo trocados. */
export function vistaTerrainShaders(
  shaders: TerrainShaderLines,
  enabled: boolean = VISTA_ENABLED,
): TerrainShaderLines {
  if (!enabled) return shaders;
  const definitions = TERRAIN_FUNCTIONS.reduce<readonly string[]>(
    (lines, [signature, body]) => replaceGlslFunction(lines, signature, body),
    shaders.fragmentDefinitions,
  );
  const end = shaders.fragmentDiffuse.lastIndexOf(DIFFUSE_END);
  return {
    fragmentDefinitions: [
      ...definitions,
      ...vista.extraDefs,
      ...vista.shadeDefs,
      ...vista.cragDefs,
    ],
    fragmentDiffuse: [
      ...shaders.fragmentDiffuse.slice(0, end),
      ...vista.extraDiffuse,
      ...shaders.fragmentDiffuse.slice(end),
    ],
  };
}

/** Perspectiva aérea da vista no lugar da névoa padrão, para todos os materiais de uma vez. */
export function vistaFogFunctions(lines: readonly string[]): readonly string[] {
  return VISTA_ENABLED ? replaceGlslFunction(lines, FOG_TERMS, vista.fogTerms) : lines;
}

/** Funções da sombra de nuvem para os shaders próprios da vista (`noise` lê o ruído do chão). */
export function withVistaCloudShadow(glsl: string, noise: string): string {
  return glsl
    .replace('__NOISE_VALUE_GLSL__', noise)
    .replace('__CLOUD_SHADOW_GLSL__', vista.cloudShadow.join('\n'));
}

/** Céu da vista: azul claro que chega creme ao horizonte, com nuvens pintadas no domo. */
export function vistaSkyFragment(lines: readonly string[]): readonly string[] {
  return VISTA_ENABLED ? vista.sky : lines;
}

const LEAF_MAIN = 'void main(void) {';
const LEAF_START = '  float creviceAo =';
const LEAF_END = '  gl_FragColor = vec4(clamp(leaf';

/** Copa de perto com a mesma conta de luz da copa de longe (`treeFragment`). */
export function vistaLeafFragment(
  lines: readonly string[],
  enabled: boolean = VISTA_ENABLED,
): readonly string[] {
  if (!enabled) return lines;
  const main = lines.indexOf(LEAF_MAIN);
  const start = lines.findIndex((line) => line.startsWith(LEAF_START));
  const end = lines.findIndex((line) => line.startsWith(LEAF_END));
  if (main < 0 || start < main || end < start) {
    throw new Error('Trecho da copa ausente no shader das árvores.');
  }
  return [
    ...lines.slice(0, main),
    ...vista.leafDefs,
    ...lines.slice(main, start),
    ...vista.leaf,
    ...lines.slice(end),
  ];
}

const GRASS_MAIN = 'void main(void) {';
const GRASS_LIT = '  color *= skyTint * vSlopeLight * cloud;';
const GRASS_GROUND = '* vGroundLight * cloud;';
const GRASS_GROUND_SHADED =
  '* vGroundLight * cloud * mix(vec3(1.0), vec3(0.56, 0.68, 0.80), treeShade);';

/** Grama da vista: escurece debaixo das árvores no mesmo lugar em que o chão escurece. */
export function vistaGrassFragment(
  lines: readonly string[],
  enabled: boolean = VISTA_ENABLED,
): readonly string[] {
  if (!enabled) return lines;
  const main = lines.indexOf(GRASS_MAIN);
  const lit = lines.indexOf(GRASS_LIT);
  if (main < 0 || lit < main) throw new Error('Trecho da luz ausente no shader da grama.');
  return [
    ...lines.slice(0, main),
    'uniform vec4 vistaShadeWindow;',
    ...vista.extraDefs,
    ...vista.shadeDefs,
    ...lines.slice(main, lit),
    ...vista.grassLit,
    ...lines.slice(lit + 1).map((line) => line.replace(GRASS_GROUND, GRASS_GROUND_SHADED)),
  ];
}
