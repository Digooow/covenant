import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Effect } from '@babylonjs/core/Materials/effect';
import { WORLD_WIND_HEIGHT } from '@covenant/shared';
import { ATMOSPHERE_FOG_GLSL, ATMOSPHERE_FOG_TOKEN } from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP } from './world-curvature.model';
import foliageShaders from './world-foliage-shaders.data.json';
import { LEAF_SHELL_RULES } from './world-leaf-shell.model';
import { GRASS_WIND } from './world-wind.model';

export const PAINTED_TREE_LOOK = {
  WIND_SHARE: 0.35,
  SHADE_FLOOR: 0.56,
  SUN_GAIN: 0.58,
  SHADOW_LIFT_GAMMA: 0.92,
  TINT_SPREAD: 0.14,
} as const;

function glslFloat(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

/** Névoa por vértice, como na grama: cartões de folha são pequenos e a névoa muda em centenas de metros. */
const FOLIAGE_VERTEX = foliageShaders.vertex
  .join('\n')
  .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
  .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP)
  .replace('__GRASS_MAX_TIP_BEND__', glslFloat(GRASS_WIND.MAX_TIP_BEND_M))
  .replace('__TREE_BASE_FREQ_HZ__', glslFloat(WORLD_WIND_HEIGHT.TREE_BASE_FREQ_HZ))
  .replace('__TREE_REF_HEIGHT_M__', glslFloat(WORLD_WIND_HEIGHT.TREE_REF_HEIGHT_M))
  .replace('__TREE_SWAY_SHARE__', glslFloat(WORLD_WIND_HEIGHT.TREE_SWAY_SHARE))
  .replace('__SHELL_LITTER_SIZE__', glslFloat(LEAF_SHELL_RULES.litterSize));
/**
 * Linha câmera → personagem: só as folhas no caminho ficam vazadas em pontilhado (parte fica),
 * nada some com a câmera acima da copa e as folhas coladas na lente abrem.
 */
const SIGHT = foliageShaders.sight;

const FOLIAGE_FRAGMENT = foliageShaders.fragment
  .join('\n')
  .replace('__SHADOW_LIFT_GAMMA__', String(PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA))
  .replace('__SIGHT_OVERHEAD_START_M__', glslFloat(SIGHT.OVERHEAD_START_M))
  .replace('__SIGHT_OVERHEAD_END_M__', glslFloat(SIGHT.OVERHEAD_END_M))
  .replace('__SIGHT_SEE_THROUGH_KEEP__', glslFloat(SIGHT.SEE_THROUGH_KEEP));

export const FOLIAGE_SHADER_NAME = 'covenantFoliage';

export function ensureFoliageShaderRegistered(): void {
  const vs = `${FOLIAGE_SHADER_NAME}VertexShader`;
  const fs = `${FOLIAGE_SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) Effect.ShadersStore[vs] = FOLIAGE_VERTEX;
  if (!Effect.ShadersStore[fs]) Effect.ShadersStore[fs] = FOLIAGE_FRAGMENT;
}
