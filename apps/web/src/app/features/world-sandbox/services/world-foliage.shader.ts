import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ATMOSPHERE_FOG_GLSL, ATMOSPHERE_FOG_TOKEN } from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP } from './world-curvature.model';
import foliageShaders from './world-foliage-shaders.data.json';

export const PAINTED_TREE_LOOK = {
  WIND_SHARE: 0.35,
  SHADE_FLOOR: 0.56,
  SUN_GAIN: 0.58,
  SHADOW_LIFT_GAMMA: 0.92,
  TINT_SPREAD: 0.14,
} as const;

const FOLIAGE_VERTEX = foliageShaders.vertex
  .join('\n')
  .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
const FOLIAGE_FRAGMENT = foliageShaders.fragment
  .join('\n')
  .replace('__SHADOW_LIFT_GAMMA__', String(PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA))
  .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL);

export const FOLIAGE_SHADER_NAME = 'covenantFoliage';

export function ensureFoliageShaderRegistered(): void {
  const vs = `${FOLIAGE_SHADER_NAME}VertexShader`;
  const fs = `${FOLIAGE_SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) Effect.ShadersStore[vs] = FOLIAGE_VERTEX;
  if (!Effect.ShadersStore[fs]) Effect.ShadersStore[fs] = FOLIAGE_FRAGMENT;
}
