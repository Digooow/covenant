import type { GrassShaderVariant } from '../services/world-grass-variant.util';
import { GRASS_VERTEX } from '../services/world-grass.material';
import { GPU_CLUMP } from './gpu-clump.model';

/** Atributos por cópia, lidos direto do registro de 24 bytes que a placa escolheu. */
export const CLUMP_ATTRIBUTES = {
  TURN: 'clumpTurn',
  PLACE: 'clumpPlace',
  TINT: 'clumpTint',
} as const;

const DECLARE = `attribute vec4 ${CLUMP_ATTRIBUTES.TURN};
attribute vec3 ${CLUMP_ATTRIBUTES.PLACE};
attribute vec4 ${CLUMP_ATTRIBUTES.TINT};
#ifdef FLOWER_KIT
#define tint vec4(clumpTint.rgb * ${GPU_CLUMP.TINT_MAX}.0, clumpTint.a * 255.0)
#else
#define tint (clumpTint * ${GPU_CLUMP.TINT_MAX}.0)
#endif`;

/** A mesma matriz do lote de sempre, montada a partir do giro e do lugar. */
const PLACE = `  vec2 turn = clumpTurn.xy * ${GPU_CLUMP.SPREAD_MAX}.0;
  mat4 finalWorld = mat4(
    vec4(turn.x, 0.0, -turn.y, 0.0),
    vec4(0.0, clumpTurn.z * ${GPU_CLUMP.LIFT_MAX}.0, 0.0, 0.0),
    vec4(turn.y, 0.0, turn.x, 0.0),
    vec4(clumpPlace, 1.0));`;

function swap(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`Shader da grama sem "${from}".`);
  return source.replace(from, to);
}

/** A grama de sempre (cor, vento, névoa), lendo o tufo compacto no lugar da matriz. */
export const CLUMP_GRASS_SHADER: GrassShaderVariant = {
  name: 'covenantGrassPlaca',
  vertex: [
    ['attribute vec4 tint;', DECLARE],
    ['#include<instancesDeclaration>', ''],
    ['  #include<instancesVertex>', PLACE],
  ].reduce((source, [from = '', to = '']) => swap(source, from, to), GRASS_VERTEX),
  instanceAttributes: Object.values(CLUMP_ATTRIBUTES),
};
