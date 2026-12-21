import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { GRASS_LOOK } from './world-grass.material';
import {
  PAINTED_TERRAIN_LOOK,
  TERRAIN_LAYERS,
  TERRAIN_SPLAT_ATTRIBUTES,
  type TerrainLook,
} from './world-terrain-layers';
import {
  DEFAULT_TERRAIN_ANISOTROPY,
  type TerrainTextureArray,
  type TerrainTextureArrayFactory,
  createTerrainTextureArray,
} from './world-terrain-texture-array';

export const TERRAIN_TEXTURE_SIZES = { FULL: 1024, BALANCED: 512, LITE: 512 } as const;
export const TERRAIN_ANISOTROPY = { ultra: 4, balanced: 2, lite: 1 } as const;

const TERRAIN_PLUGIN_PRIORITY = 200;
const TERRAIN_SAMPLER = 'terrainLayers';
const TILE_UNIFORMS = ['terrainTilesA', 'terrainTilesB', 'terrainTilesC', 'terrainTilesD'] as const;
const FLOATS_PER_VEC4 = 4;
const TERRAIN_CALM = {
  START_M: '22.0',
  END_M: '130.0',
  MAX_SHARE: '0.7',
  MIP_BIAS: '4.0',
} as const;
const ROCK_LAYER_INDEX = TERRAIN_LAYERS.indexOf('rocha');
const CARPET_UNIFORM = 'terrainCarpet';

export const TERRAIN_CARPET = {
  LAYERS: ['grama', 'folhas', 'musgo', 'grama-seca', 'grama-flores', 'terra'],
  DRY_LAYER: 'grama-seca',
  NEAR_SHARE: 0.8,
  FAR_SHARE: 0.88,
  /** Perto da câmera o chão sob a grama escurece como a sombra entre as lâminas, não como pintura. */
  NEAR_SHADE: 0.62,
  SHADE_START_M: 8,
  SHADE_END_M: 36,
  GAIN: 0.94,
  DEFAULT_REACH_M: 160,
  REACH_START_SHARE: 0.35,
  STROKE_TILE_SHARE: 0.42,
} as const;

const glslVec3 = (hex: string): string => {
  const { r, g, b } = Color3.FromHexString(hex);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

const CARPET_LAYER_INDICES = TERRAIN_CARPET.LAYERS.map((layer) => TERRAIN_LAYERS.indexOf(layer));
const DRY_LAYER_INDEX = TERRAIN_LAYERS.indexOf(TERRAIN_CARPET.DRY_LAYER);
const GRASS_LAYER_INDEX = TERRAIN_LAYERS.indexOf('grama');

class TerrainSplatDefines extends MaterialDefines {
  TERRAIN_SPLAT = false;
}

const VERTEX_DEFINITIONS = TERRAIN_SPLAT_ATTRIBUTES.map(
  ({ name, varying }) => `attribute vec4 ${name};\nvarying vec4 ${varying};`,
).join('\n');

const VERTEX_MAIN_END = TERRAIN_SPLAT_ATTRIBUTES.map(
  ({ name, varying }) => `${varying} = ${name};`,
).join('\n');

const FRAGMENT_DEFINITIONS = `
${TERRAIN_SPLAT_ATTRIBUTES.map(({ varying }) => `varying vec4 ${varying};`).join('\n')}
uniform highp sampler2DArray ${TERRAIN_SAMPLER};
float terrainCalm = 0.0;
float terrainTileFor(int layer) {
  vec4 group = layer < 4 ? terrainTilesA : layer < 8 ? terrainTilesB : layer < 12 ? terrainTilesC : terrainTilesD;
  int lane = layer - (layer / 4) * 4;
  return lane == 0 ? group.x : lane == 1 ? group.y : lane == 2 ? group.z : group.w;
}
vec3 terrainPlanar(int layer, vec2 coords, float tileMetres) {
  vec3 uvw = vec3(coords / tileMetres, float(layer));
  vec3 near = texture(${TERRAIN_SAMPLER}, uvw).rgb;
  if (terrainCalm > 0.0) near = mix(near, texture(${TERRAIN_SAMPLER}, uvw, ${TERRAIN_CALM.MIP_BIAS}).rgb, terrainCalm);
  vec2 far = mat2(0.8, -0.6, 0.6, 0.8) * coords / (tileMetres * 4.3) + 0.37;
  float macro = dot(texture(${TERRAIN_SAMPLER}, vec3(far, float(layer))).rgb, vec3(0.3333));
  return near * (0.72 + 0.56 * macro);
}
vec3 terrainCarpetColor(vec3 position, float dry) {
  vec2 p = position.xz;
  float meadow = sin(p.x * 0.045 + sin(p.y * 0.031) * 1.7) * 0.5 + sin(p.y * 0.052 + p.x * 0.013) * 0.5;
  vec3 field = mix(${glslVec3(GRASS_LOOK.BASE)}, ${glslVec3(GRASS_LOOK.TIP)}, 0.6) * (1.0 + meadow * 0.12)
    + vec3(0.07, 0.06, -0.02) * max(meadow, 0.0);
  field = mix(field, field * vec3(1.45, 1.0, 0.6), dry);
  float tile = terrainTileFor(${GRASS_LAYER_INDEX}) * ${TERRAIN_CARPET.STROKE_TILE_SHARE.toFixed(2)};
  float stroke = dot(texture(${TERRAIN_SAMPLER}, vec3(p / tile, float(${GRASS_LAYER_INDEX}))).rgb, vec3(0.3333));
  float fine = dot(texture(${TERRAIN_SAMPLER}, vec3(p / (tile * 0.42) + 0.23, float(${GRASS_LAYER_INDEX}))).rgb, vec3(0.3333));
  return field * (0.76 + stroke * 0.36 + fine * 0.22) * ${CARPET_UNIFORM}.z;
}
vec3 terrainLayerColor(int layer, vec3 position, vec3 normal) {
  float tileMetres = terrainTileFor(layer);
  if (layer != ${ROCK_LAYER_INDEX}) return terrainPlanar(layer, position.xz, tileMetres);
  vec3 weights = pow(abs(normal), vec3(4.0));
  weights /= max(weights.x + weights.y + weights.z, 0.0001);
  return texture(${TERRAIN_SAMPLER}, vec3(position.zy / tileMetres, float(layer))).rgb * weights.x
    + terrainPlanar(layer, position.xz, tileMetres) * weights.y
    + texture(${TERRAIN_SAMPLER}, vec3(position.xy / tileMetres, float(layer))).rgb * weights.z;
}
`;

const FRAGMENT_DIFFUSE = `
#ifdef TERRAIN_SPLAT
float terrainWeights[${TERRAIN_LAYERS.length}];
terrainWeights[0] = clamp(1.0 - dot(vSplat, vec4(1.0)) - dot(vSplatB, vec4(1.0)) - dot(vSplatC, vec4(1.0)), 0.0, 1.0);
${TERRAIN_SPLAT_ATTRIBUTES.flatMap(({ varying }, group) =>
  ['x', 'y', 'z', 'w'].map(
    (lane, index) => `terrainWeights[${1 + group * FLOATS_PER_VEC4 + index}] = ${varying}.${lane};`,
  ),
).join('\n')}
float terrainRaw = 0.0;
for (int layer = 0; layer < ${TERRAIN_LAYERS.length}; layer++) terrainRaw += terrainWeights[layer];
float terrainInvRaw = 1.0 / max(terrainRaw, 0.0001);
float terrainCarpetShare = (${CARPET_LAYER_INDICES.map((index) => `terrainWeights[${index}]`).join(' + ')}) * terrainInvRaw;
float terrainDry = terrainWeights[${DRY_LAYER_INDEX}] * terrainInvRaw;
float terrainCamDist = distance(vPositionW, vEyePosition.xyz);
float terrainReach = smoothstep(${CARPET_UNIFORM}.x * ${TERRAIN_CARPET.REACH_START_SHARE.toFixed(2)}, ${CARPET_UNIFORM}.x, terrainCamDist);
float terrainCarpetMix = terrainCarpetShare * mix(${CARPET_UNIFORM}.y, ${CARPET_UNIFORM}.w, terrainReach);
float terrainShadeFade = smoothstep(${TERRAIN_CARPET.SHADE_START_M.toFixed(1)}, ${TERRAIN_CARPET.SHADE_END_M.toFixed(1)}, terrainCamDist);
vec3 terrainCarpetTone = terrainCarpetColor(vPositionW, terrainDry) * mix(${TERRAIN_CARPET.NEAR_SHADE.toFixed(2)}, 1.0, terrainShadeFade);
if (terrainCarpetMix >= 0.995) {
  baseColor.rgb = terrainCarpetTone;
} else {
  vec3 terrainNormal = vNormalW / max(length(vNormalW), 0.0001);
  terrainCalm = smoothstep(${TERRAIN_CALM.START_M}, ${TERRAIN_CALM.END_M}, terrainCamDist) * ${TERRAIN_CALM.MAX_SHARE};
  int topIdx0 = 0; int topIdx1 = -1; int topIdx2 = -1; int topIdx3 = -1;
  float topW0 = -1.0; float topW1 = -1.0; float topW2 = -1.0; float topW3 = -1.0;
  for (int layer = 0; layer < ${TERRAIN_LAYERS.length}; layer++) {
    float w = terrainWeights[layer];
    if (w < 0.004) continue;
    if (w > topW0) {
      topW3 = topW2; topIdx3 = topIdx2;
      topW2 = topW1; topIdx2 = topIdx1;
      topW1 = topW0; topIdx1 = topIdx0;
      topW0 = w; topIdx0 = layer;
    } else if (w > topW1) {
      topW3 = topW2; topIdx3 = topIdx2;
      topW2 = topW1; topIdx2 = topIdx1;
      topW1 = w; topIdx1 = layer;
    } else if (w > topW2) {
      topW3 = topW2; topIdx3 = topIdx2;
      topW2 = w; topIdx2 = layer;
    } else if (w > topW3) {
      topW3 = w; topIdx3 = layer;
    }
  }
  vec3 terrainColor = vec3(0.0);
  float terrainTotal = 0.0;
  int topLayers[4];
  topLayers[0] = topIdx0; topLayers[1] = topIdx1; topLayers[2] = topIdx2; topLayers[3] = topIdx3;
  float topWeights[4];
  topWeights[0] = topW0; topWeights[1] = topW1; topWeights[2] = topW2; topWeights[3] = topW3;
  for (int slot = 0; slot < 4; slot++) {
    int layer = topLayers[slot];
    float weight = topWeights[slot];
    if (layer < 0 || weight < 0.004) continue;
    vec3 layerColor = terrainLayerColor(layer, vPositionW, terrainNormal);
    float sharpened = weight * pow(dot(layerColor, vec3(0.3333)) + 0.35, 4.0);
    terrainColor += layerColor * sharpened;
    terrainTotal += sharpened;
  }
  baseColor.rgb = mix(terrainColor / max(terrainTotal, 0.0001), terrainCarpetTone, terrainCarpetMix);
}
#endif
`;

export class TerrainSplatPlugin extends MaterialPluginBase {
  private readonly layers: TerrainTextureArray;
  private readonly tileGroups: readonly (readonly [string, number, number, number, number])[];
  carpetReachM: number = TERRAIN_CARPET.DEFAULT_REACH_M;

  constructor(material: StandardMaterial, look: TerrainLook, layers: TerrainTextureArray) {
    super(material, 'TerrainSplat', TERRAIN_PLUGIN_PRIORITY, { TERRAIN_SPLAT: false });
    this.layers = layers;
    const tiles = TERRAIN_LAYERS.map((layer) => look.tileMetres[layer]);
    this.tileGroups = TILE_UNIFORMS.map((name, group) => {
      const base = group * FLOATS_PER_VEC4;
      return [
        name,
        tiles[base] ?? 1,
        tiles[base + 1] ?? 1,
        tiles[base + 2] ?? 1,
        tiles[base + 3] ?? 1,
      ] as const;
    });
    this._enable(true);
  }

  static attach(
    material: StandardMaterial,
    look: TerrainLook,
    layers: TerrainTextureArray,
  ): TerrainSplatPlugin {
    return new TerrainSplatPlugin(material, look, layers);
  }

  override getClassName(): string {
    return 'TerrainSplatPlugin';
  }

  override prepareDefines(defines: MaterialDefines): void {
    (defines as unknown as TerrainSplatDefines).TERRAIN_SPLAT = true;
  }

  override getAttributes(attributes: string[]): void {
    attributes.push(...TERRAIN_SPLAT_ATTRIBUTES.map((attribute) => attribute.name));
  }

  override getSamplers(samplers: string[]): void {
    samplers.push(TERRAIN_SAMPLER);
  }

  override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [...TILE_UNIFORMS, CARPET_UNIFORM].map((name) => ({
        name,
        size: FLOATS_PER_VEC4,
        type: 'vec4',
      })),
      fragment: [...TILE_UNIFORMS, CARPET_UNIFORM]
        .map((name) => `uniform vec4 ${name};`)
        .join('\n'),
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    for (const [name, x, y, z, w] of this.tileGroups) {
      uniformBuffer.updateFloat4(name, x, y, z, w);
    }
    uniformBuffer.updateFloat4(
      CARPET_UNIFORM,
      this.carpetReachM,
      TERRAIN_CARPET.NEAR_SHARE,
      TERRAIN_CARPET.GAIN,
      TERRAIN_CARPET.FAR_SHARE,
    );
    uniformBuffer.setTexture(TERRAIN_SAMPLER, this.layers.texture);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFINITIONS,
        CUSTOM_VERTEX_MAIN_END: VERTEX_MAIN_END,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFINITIONS,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_DIFFUSE,
    };
  }

  override isReadyForSubMesh(): boolean {
    return this.layers.isLoaded();
  }

  override dispose(): void {
    this.layers.texture.dispose();
  }
}

export function createTerrainSplatMaterial(
  scene: Scene,
  textureSize: number = TERRAIN_TEXTURE_SIZES.FULL,
  look: TerrainLook = PAINTED_TERRAIN_LOOK,
  createLayers: TerrainTextureArrayFactory = (s, l, sz, aniso) =>
    createTerrainTextureArray(s, l, sz, undefined, aniso),
  anisotropy: number = DEFAULT_TERRAIN_ANISOTROPY,
): StandardMaterial {
  const material = new StandardMaterial(`world-terrain-${look.id}`, scene);
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  TerrainSplatPlugin.attach(material, look, createLayers(scene, look, textureSize, anisotropy));
  return material;
}

export function setTerrainCarpetReach(material: StandardMaterial, reachM: number): void {
  const plugin = material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
  if (plugin) plugin.carpetReachM = reachM;
}
