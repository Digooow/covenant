import { Effect } from '@babylonjs/core/Materials/effect';
import type { HardwareTier } from '@covenant/shared';
import { vistaFogFunctions } from '../vista/vista-shaders';
import { ATMOSPHERE_AIR } from './world-atmosphere-air.model';
import atmosphereShaders from './world-atmosphere-shaders.data.json';

/**
 * Shaders da atmosfera redonda (MEL-68/MEL-69): as constantes do ar saem do mesmo modelo da
 * CPU, então céu, névoa e testes usam os mesmos números.
 */
export const ATMOSPHERE_SHADER = {
  TRANSMITTANCE: 'covenantAtmoTransmittance',
  SKY_VIEW: 'covenantAtmoSkyView',
  TRANSMITTANCE_STEPS: 64,
  /** A tabela do céu guarda a radiância dividida por isto (cabe em textura de 8 bits se preciso). */
  LUT_SCALE: 0.125,
} as const;

/** Passos ao longo de cada direção da tabela do céu: a tabela é pequena, então é barato. */
const VIEW_STEPS: Readonly<Record<HardwareTier, number>> = { ultra: 32, balanced: 28, lite: 20 };

function glslFloat(value: number): string {
  const text = String(value);
  return /[.e]/.test(text) ? text : `${text}.0`;
}

function glslVec3(value: readonly number[]): string {
  return `vec3(${value.map((v) => glslFloat(v)).join(', ')})`;
}

export function atmosphereGlslConstants(tier: HardwareTier): string {
  const air = ATMOSPHERE_AIR;
  return [
    `#define ATMO_TRANSMITTANCE_STEPS ${ATMOSPHERE_SHADER.TRANSMITTANCE_STEPS}`,
    `#define ATMO_VIEW_STEPS ${VIEW_STEPS[tier]}`,
    `const float ATMO_RADIUS = ${glslFloat(air.PLANET_RADIUS_M)};`,
    `const float ATMO_LIGHT_RADIUS = ${glslFloat(air.LIGHT_RADIUS_M)};`,
    `const float ATMO_TOP = ${glslFloat(air.TOP_M)};`,
    `const float ATMO_SCALE_R = ${glslFloat(air.RAYLEIGH_SCALE_M)};`,
    `const float ATMO_SCALE_M = ${glslFloat(air.MIE_SCALE_M)};`,
    `const vec3 ATMO_RAYLEIGH = ${glslVec3(air.RAYLEIGH_BETA)};`,
    `const float ATMO_MIE_SCATTER = ${glslFloat(air.MIE_SCATTER)};`,
    `const float ATMO_MIE_EXT = ${glslFloat(air.MIE_EXTINCTION)};`,
    `const float ATMO_MIE_G = ${glslFloat(air.MIE_G)};`,
    `const vec3 ATMO_OZONE = ${glslVec3(air.OZONE_ABSORPTION)};`,
    `const float ATMO_OZONE_CENTER = ${glslFloat(air.OZONE_CENTER_M)};`,
    `const float ATMO_OZONE_HALF = ${glslFloat(air.OZONE_HALF_WIDTH_M)};`,
    `const float ATMO_SUN_POWER = ${glslFloat(air.SUN_POWER)};`,
    `const float ATMO_EXPOSURE = ${glslFloat(air.EXPOSURE)};`,
    `const float ATMO_MULTI = ${glslFloat(air.MULTI_SCATTER)};`,
    `const vec3 ATMO_GROUND_ALBEDO = ${glslVec3(air.GROUND_ALBEDO)};`,
    `const vec3 ATMO_AIRGLOW = ${glslVec3(air.AIRGLOW)};`,
    `const float ATMO_LUT_SCALE = ${glslFloat(ATMOSPHERE_SHADER.LUT_SCALE)};`,
  ].join('\n');
}

/** Constantes do ar + funções comuns, prontas para colar num shader. */
export function atmosphereGlslHeader(tier: HardwareTier): string {
  return `${atmosphereGlslConstants(tier)}\n${atmosphereShaders.common.join('\n')}`;
}

function withHeader(lines: readonly string[], tier: HardwareTier): string {
  return lines.join('\n').replace('__ATMO_HEADER__', atmosphereGlslHeader(tier));
}

export interface AtmosphereShaderNames {
  readonly transmittance: string;
  readonly skyView: string;
}

/**
 * Registra os shaders das tabelas (nome + `FragmentShader`, como a `ProceduralTexture` procura).
 * O nome leva o perfil, porque o número de passos muda com ele.
 */
export function registerAtmosphereShaders(tier: HardwareTier): AtmosphereShaderNames {
  const names = {
    transmittance: `${ATMOSPHERE_SHADER.TRANSMITTANCE}_${tier}`,
    skyView: `${ATMOSPHERE_SHADER.SKY_VIEW}_${tier}`,
  };
  Effect.ShadersStore[`${names.transmittance}FragmentShader`] ??= withHeader(
    atmosphereShaders.transmittanceFragment,
    tier,
  );
  Effect.ShadersStore[`${names.skyView}FragmentShader`] ??= withHeader(
    atmosphereShaders.skyViewFragment,
    tier,
  );
  return names;
}

/** Uniformes da névoa da atmosfera (MEL-69), na ordem do bloco do plugin de material. */
export const ATMOSPHERE_FOG_UNIFORMS = [
  'atmoCam',
  'atmoExtR',
  'atmoExtM',
  'atmoInSun',
  'atmoInAway',
  'atmoSun',
] as const;

export const ATMOSPHERE_FOG_DECLARATIONS = atmosphereShaders.fogDeclarations.join('\n');
export const ATMOSPHERE_FOG_FUNCTIONS = vistaFogFunctions(atmosphereShaders.fogFunctions).join(
  '\n',
);
export const ATMOSPHERE_FOG_FUNCTIONS_WGSL = atmosphereShaders.fogFunctionsWgsl.join('\n');

/** Declarações + funções da névoa, para os shaders próprios (grama, copas, horizonte). */
export const ATMOSPHERE_FOG_GLSL = `${ATMOSPHERE_FOG_DECLARATIONS}\n${ATMOSPHERE_FOG_FUNCTIONS}`;

/** Marca que os shaders próprios trocam pelo bloco da névoa. */
export const ATMOSPHERE_FOG_TOKEN = '__ATMO_FOG_GLSL__';
