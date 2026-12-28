import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { GRASS_LOOK } from './world-grass.material';
import { groundLightOf } from './world-ground-light';
import { BLADE_MEADOW_GLSL, MEADOW_SAMPLER, meadowTextureOf } from './world-meadow-top';
import { NOISE_SAMPLER, groundNoiseOf, groundToneGlsl } from './world-ground-tone';
import { groundToneToWgsl } from './world-ground-tone-wgsl.util';

const PLUGIN_NAME = 'PlantGroundTone';
/** Antes da névoa da atmosfera (220), no mesmo ponto do shader. */
const PLUGIN_PRIORITY = 215;
const SKY_UNIFORM = 'plantGroundSky';
const LOOK_UNIFORM = 'plantGroundLook';
const CLOUD_UNIFORM = 'plantGroundCloud';

export interface PlantGroundLook {
  /** Peso de `grama-seca` do chão onde a planta nasce (0 verde; ~0,84 no meio do campo de trigo). */
  readonly dry: number;
  /** Quanto da cor do chão a planta toma de longe. A flor guarda mais da cor dela. */
  readonly blend: number;
}

/** Distância da câmera (m) em que a planta começa a tomar a cor do chão e em que termina. */
export const PLANT_GROUND_MERGE = { START_M: 10, END_M: 70 } as const;

const GROUND_GLSL = `${groundToneGlsl(GRASS_LOOK.BASE, GRASS_LOOK.TIP)}\n${BLADE_MEADOW_GLSL}`;
const { START_M, END_M } = PLANT_GROUND_MERGE;
const MERGE = `smoothstep(${START_M.toFixed(1)}, ${END_M.toFixed(1)}, plantDist)`;

/** De perto a planta segue com a luz dela, mas nunca mais clara que isto: à noite ela brilhava. */
const GLOW_LIMIT = '1.3';

const FRAGMENT_GLSL = `
#ifdef PLANT_GROUND_TONE
  float plantDist = distance(vPositionW, vEyePosition.xyz);
  float plantMerge = ${MERGE};
  vec3 plantOwn = toGammaSpace(max(surfaceAlbedo, vec3(0.0)));
  float plantCloud = ${CLOUD_UNIFORM}.z * ${CLOUD_UNIFORM}.w > 0.001 ? terrainCloudShadow(vPlantRoot, ${CLOUD_UNIFORM}) : 1.0;
  vec3 plantSky = ${SKY_UNIFORM}.rgb * plantCloud;
  vec3 plantGlow = plantOwn * plantSky * ${GLOW_LIMIT};
  vec3 plantFar = plantOwn;
  if (plantMerge > 0.0) {
    plantFar = mix(plantOwn, groundToneAt(vPlantRoot, ${LOOK_UNIFORM}.x, plantDist), ${LOOK_UNIFORM}.y);
    plantFar *= meadowLight(vPositionW.xz, ${LOOK_UNIFORM}.x, plantDist, ${LOOK_UNIFORM}.zw);
  }
  plantFar *= plantSky;
#ifdef IMAGEPROCESSING
  plantGlow = applyImageProcessing(vec4(toLinearSpace(plantGlow), 1.0)).rgb;
  plantFar = applyImageProcessing(vec4(toLinearSpace(plantFar), 1.0)).rgb;
#endif
  finalColor.rgb = mix(min(finalColor.rgb, plantGlow), plantFar, plantMerge);
#endif
`;

const FRAGMENT_WGSL = `
#ifdef PLANT_GROUND_TONE
  let plantDist = distance(fragmentInputs.vPositionW, scene.vEyePosition.xyz);
  let plantMerge = ${MERGE};
  let plantOwn = toGammaSpaceVec3(max(surfaceAlbedo, vec3f(0.0)));
  let plantShade = uniforms.${CLOUD_UNIFORM};
  let plantCloud = select(1.0, terrainCloudShadow(fragmentInputs.vPlantRoot, plantShade), plantShade.z * plantShade.w > 0.001);
  let plantSky = uniforms.${SKY_UNIFORM}.rgb * plantCloud;
  var plantGlow = plantOwn * plantSky * ${GLOW_LIMIT};
  var plantFar = plantOwn;
  if (plantMerge > 0.0) {
    let plantLook = uniforms.${LOOK_UNIFORM};
    plantFar = mix(plantOwn, groundToneAt(fragmentInputs.vPlantRoot, plantLook.x, plantDist), plantLook.y);
    plantFar *= meadowLight(fragmentInputs.vPositionW.xz, plantLook.x, plantDist, plantLook.zw);
  }
  plantFar *= plantSky;
#ifdef IMAGEPROCESSING
  plantGlow = applyImageProcessing(vec4f(toLinearSpaceVec3(plantGlow), 1.0)).rgb;
  plantFar = applyImageProcessing(vec4f(toLinearSpaceVec3(plantFar), 1.0)).rgb;
#endif
  finalColor = vec4f(mix(min(finalColor.rgb, plantGlow), plantFar, plantMerge), finalColor.a);
#endif
`;

const guarded = (code: string): string => `#ifdef PLANT_GROUND_TONE\n${code}\n#endif`;

const CODE_GLSL: Readonly<Record<string, Record<string, string>>> = {
  vertex: {
    CUSTOM_VERTEX_DEFINITIONS: guarded('varying vec2 vPlantRoot;'),
    CUSTOM_VERTEX_MAIN_END: guarded('vPlantRoot = finalWorld[3].xz;'),
  },
  fragment: {
    CUSTOM_FRAGMENT_DEFINITIONS: guarded(`varying vec2 vPlantRoot;\n${GROUND_GLSL}`),
    CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: FRAGMENT_GLSL,
  },
};

const CODE_WGSL: Readonly<Record<string, Record<string, string>>> = {
  vertex: {
    CUSTOM_VERTEX_DEFINITIONS: guarded('varying vPlantRoot: vec2f;'),
    CUSTOM_VERTEX_MAIN_END: guarded('vertexOutputs.vPlantRoot = finalWorld[3].xz;'),
  },
  fragment: {
    CUSTOM_FRAGMENT_DEFINITIONS: guarded(
      `varying vPlantRoot: vec2f;\n${groundToneToWgsl(GROUND_GLSL, [NOISE_SAMPLER, MEADOW_SAMPLER])}`,
    ),
    CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: FRAGMENT_WGSL,
  },
};

/**
 * Planta baixa vista de longe termina no tom do chão embaixo dela, com a mesma luz do céu que a
 * grama usa. Antes cada tufo de trigo ficava bem mais claro que o campo, sobretudo à noite: visto do
 * alto virava um pontilhado, e a borda do campo desenhava um arco em volta do herói (relato do
 * Rodrigo, 2026-12-28, voando a 112 e 204 m). Nenhuma planta some nem muda de lugar.
 */
export class PlantGroundTonePlugin extends MaterialPluginBase {
  look: PlantGroundLook = { dry: 0, blend: 1 };

  constructor(private readonly host: PBRMaterial) {
    super(host, PLUGIN_NAME, PLUGIN_PRIORITY, { PLANT_GROUND_TONE: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'PlantGroundTonePlugin';
  }

  override isCompatible(language: ShaderLanguage): boolean {
    return language === ShaderLanguage.GLSL || language === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['PLANT_GROUND_TONE'] = true;
  }

  override getSamplers(samplers: string[]): void {
    samplers.push(NOISE_SAMPLER, MEADOW_SAMPLER);
  }

  override getUniforms(language?: ShaderLanguage): {
    ubo: { name: string; size: number; type: string }[];
    fragment?: string;
  } {
    const ubo = [SKY_UNIFORM, LOOK_UNIFORM, CLOUD_UNIFORM].map((name) => ({
      name,
      size: 4,
      type: 'vec4',
    }));
    return language === ShaderLanguage.WGSL
      ? { ubo }
      : { ubo, fragment: ubo.map(({ name }) => `uniform vec4 ${name};`).join('\n') };
  }

  /** O buffer do Babylon só reenvia o que mudou, então a luz parada não custa envio. */
  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const { flat, cloud, sun } = groundLightOf(this.host.getScene());
    uniformBuffer.updateFloat4(SKY_UNIFORM, flat.r, flat.g, flat.b, 1);
    uniformBuffer.updateFloat4(CLOUD_UNIFORM, cloud.x, cloud.y, cloud.z, cloud.w);
    uniformBuffer.updateFloat4(LOOK_UNIFORM, this.look.dry, this.look.blend, sun.x, sun.y);
    uniformBuffer.setTexture(NOISE_SAMPLER, groundNoiseOf(this.host.getScene()));
    uniformBuffer.setTexture(MEADOW_SAMPLER, meadowTextureOf(this.host.getScene()));
  }

  override getCustomCode(
    shaderType: string,
    language?: ShaderLanguage,
  ): Record<string, string> | null {
    return (language === ShaderLanguage.WGSL ? CODE_WGSL : CODE_GLSL)[shaderType] ?? null;
  }
}

export function attachPlantGroundTone(material: PBRMaterial, look: PlantGroundLook): void {
  const plugin =
    material.pluginManager?.getPlugin<PlantGroundTonePlugin>(PLUGIN_NAME) ??
    new PlantGroundTonePlugin(material);
  plugin.look = look;
}
