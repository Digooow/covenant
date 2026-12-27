import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import {
  PLANET_CURVE_GLSL_DROP,
  PLANET_CURVE_GLSL_UNIFORM,
  PLANET_CURVE_UNIFORM,
  readSceneCurveVector,
} from './world-curvature.model';
import { GRASS_LOOK } from './world-grass.material';
import terrainShaders from './world-terrain-splat-shaders.data.json';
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
export const TERRAIN_ANISOTROPY = { ultra: 16, balanced: 8, lite: 4 } as const;

const TERRAIN_PLUGIN_PRIORITY = 200;
const TERRAIN_SAMPLER = 'terrainLayers';
const TILE_UNIFORMS = ['terrainTilesA', 'terrainTilesB', 'terrainTilesC', 'terrainTilesD'] as const;
const FLOATS_PER_VEC4 = 4;
const TERRAIN_CALM = {
  START_M: '22.0',
  END_M: '130.0',
  MAX_SHARE: '0.0',
  MIP_BIAS: '1.5',
} as const;
const ROCK_LAYER_INDEX = TERRAIN_LAYERS.indexOf('rocha');
const CARPET_UNIFORM = 'terrainCarpet';
const CLOUD_SHADOW_UNIFORM = 'cloudShadow';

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
  GAIN: 0.94,
  DEFAULT_REACH_M: 160,
  REACH_START_SHARE: 0.35,
} as const;

const glslVec3 = (hex: string): string => {
  const { r, g, b } = Color3.FromHexString(hex);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

const CARPET_LAYER_INDICES = TERRAIN_CARPET.LAYERS.map((layer) => TERRAIN_LAYERS.indexOf(layer));
const DRY_LAYER_INDEX = TERRAIN_LAYERS.indexOf(TERRAIN_CARPET.DRY_LAYER);

const VERTEX_DEFINITIONS = [
  ...TERRAIN_SPLAT_ATTRIBUTES.map(
    ({ name, varying }) => `attribute vec4 ${name};\nvarying vec4 ${varying};`,
  ),
  'varying vec3 vTerrainFlatPos;',
].join('\n');

const VERTEX_UPDATE_WORLDPOS = `vTerrainFlatPos = worldPos.xyz;\n${PLANET_CURVE_GLSL_DROP}`;

const VERTEX_MAIN_END = TERRAIN_SPLAT_ATTRIBUTES.map(
  ({ name, varying }) => `${varying} = ${name};`,
).join('\n');

function fillTokens(lines: readonly string[], tokens: Readonly<Record<string, string>>): string {
  let glsl = lines.join('\n');
  for (const [token, value] of Object.entries(tokens)) glsl = glsl.replaceAll(token, value);
  return glsl;
}

const FRAGMENT_DEFINITIONS = fillTokens(terrainShaders.fragmentDefinitions, {
  __VARYINGS__: TERRAIN_SPLAT_ATTRIBUTES.map(({ varying }) => `varying vec4 ${varying};`).join(
    '\n',
  ),
  __SAMPLER__: TERRAIN_SAMPLER,
  __CALM_MIP__: TERRAIN_CALM.MIP_BIAS,
  __GRASS_BASE__: glslVec3(GRASS_LOOK.BASE),
  __GRASS_TIP__: glslVec3(GRASS_LOOK.TIP),
  __CARPET_UNIFORM__: CARPET_UNIFORM,
  __ROCK_LAYER__: String(ROCK_LAYER_INDEX),
  __PEDRAS_LAYER__: String(TERRAIN_LAYERS.indexOf('chao-pedras')),
  __CASCALHO_LAYER__: String(TERRAIN_LAYERS.indexOf('cascalho')),
  __TERRA_LAYER__: String(TERRAIN_LAYERS.indexOf('terra')),
  __RACHADA_LAYER__: String(TERRAIN_LAYERS.indexOf('terra-rachada')),
  __LAMA_LAYER__: String(TERRAIN_LAYERS.indexOf('lama')),
  __CAMINHO_LAYER__: String(TERRAIN_LAYERS.indexOf('caminho')),
  __AREIA_LAYER__: String(TERRAIN_LAYERS.indexOf('areia')),
});

const FRAGMENT_DIFFUSE = fillTokens(terrainShaders.fragmentDiffuse, {
  __LAYER_COUNT__: String(TERRAIN_LAYERS.length),
  __ROCK_LAYER__: String(ROCK_LAYER_INDEX),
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
});

export class TerrainSplatPlugin extends MaterialPluginBase {
  private readonly hostScene: Scene;
  private readonly layers: TerrainTextureArray;
  private readonly tileGroups: readonly (readonly [string, number, number, number, number])[];
  private readonly curveScratch = new Vector4();
  readonly cloudShadow = new Vector4(0, 0, 0, 0);
  private readonly lastCloudShadow = new Vector4(Number.NaN, Number.NaN, Number.NaN, Number.NaN);
  private lastUbo: UniformBuffer | null = null;
  private lastBuffer: unknown = null;
  private lastRenderId = -1;
  private lastBoundEffect: unknown = null;
  private lastBoundTexture: unknown = null;
  private lastCarpetReachM = Number.NaN;
  private lastCurveX = Number.NaN;
  private lastCurveZ = Number.NaN;
  carpetReachM: number = TERRAIN_CARPET.DEFAULT_REACH_M;

  constructor(material: StandardMaterial, look: TerrainLook, layers: TerrainTextureArray) {
    super(material, 'TerrainSplat', TERRAIN_PLUGIN_PRIORITY, { TERRAIN_SPLAT: false });
    this.hostScene = material.getScene();
    this.layers = layers;
    const t = TERRAIN_LAYERS.map((layer) => look.tileMetres[layer]);
    this.tileGroups = TILE_UNIFORMS.map((name, g) => {
      const b = g * FLOATS_PER_VEC4;
      return [name, t[b] ?? 1, t[b + 1] ?? 1, t[b + 2] ?? 1, t[b + 3] ?? 1] as const;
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
    defines['TERRAIN_SPLAT'] = true;
  }

  override getAttributes(attributes: string[]): void {
    attributes.push(...TERRAIN_SPLAT_ATTRIBUTES.map((attribute) => attribute.name));
  }

  override getSamplers(samplers: string[]): void {
    samplers.push(TERRAIN_SAMPLER);
  }

  override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    vertex: string;
    fragment: string;
  } {
    return {
      ubo: [...TILE_UNIFORMS, CARPET_UNIFORM, PLANET_CURVE_UNIFORM, CLOUD_SHADOW_UNIFORM].map(
        (name) => ({ name, size: FLOATS_PER_VEC4, type: 'vec4' }),
      ),
      vertex: PLANET_CURVE_GLSL_UNIFORM,
      fragment: [...TILE_UNIFORMS, CARPET_UNIFORM, CLOUD_SHADOW_UNIFORM]
        .map((n) => `uniform vec4 ${n};`)
        .join('\n'),
    };
  }

  private syncTerrainSampler(
    uniformBuffer: UniformBuffer,
    subMesh: SubMesh,
    sameUbo: boolean,
  ): void {
    const effect = subMesh?.effect ?? null;
    const tex = this.layers.texture;
    if (sameUbo && this.lastBoundTexture === tex && this.lastBoundEffect === effect) return;
    uniformBuffer.setTexture(TERRAIN_SAMPLER, tex);
    this.lastBoundTexture = tex;
    this.lastBoundEffect = effect;
  }

  private syncTerrainUniforms(uniformBuffer: UniformBuffer, sameUbo: boolean): void {
    if (!sameUbo) {
      for (const [name, x, y, z, w] of this.tileGroups)
        uniformBuffer.updateFloat4(name, x, y, z, w);
      this.lastCarpetReachM = this.lastCurveX = this.lastCurveZ = Number.NaN;
      this.lastCloudShadow.set(Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    }
    if (!sameUbo || this.lastCarpetReachM !== this.carpetReachM) {
      uniformBuffer.updateFloat4(
        CARPET_UNIFORM,
        this.carpetReachM,
        TERRAIN_CARPET.NEAR_SHARE,
        TERRAIN_CARPET.GAIN,
        TERRAIN_CARPET.FAR_SHARE,
      );
      this.lastCarpetReachM = this.carpetReachM;
    }
    const curve = readSceneCurveVector(this.hostScene, this.curveScratch);
    if (!sameUbo || this.lastCurveX !== curve.x || this.lastCurveZ !== curve.y) {
      uniformBuffer.updateFloat4(PLANET_CURVE_UNIFORM, curve.x, curve.y, curve.z, curve.w);
      this.lastCurveX = curve.x;
      this.lastCurveZ = curve.y;
    }
    const cs = this.cloudShadow;
    if (!sameUbo || !this.lastCloudShadow.equals(cs)) {
      uniformBuffer.updateFloat4(CLOUD_SHADOW_UNIFORM, cs.x, cs.y, cs.z, cs.w);
      this.lastCloudShadow.copyFrom(cs);
    }
  }

  override bindForSubMesh(
    uniformBuffer: UniformBuffer,
    _scene: Scene,
    _engine: unknown,
    subMesh: SubMesh,
  ): void {
    const currentBuffer = uniformBuffer.useUbo ? uniformBuffer.getBuffer() : null;
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    const renderId = this.hostScene.getRenderId();
    if (sameUbo && this.lastRenderId === renderId) {
      this.syncTerrainSampler(uniformBuffer, subMesh, sameUbo);
      return;
    }
    this.lastUbo = uniformBuffer;
    this.lastBuffer = currentBuffer;
    this.lastRenderId = renderId;
    this.syncTerrainUniforms(uniformBuffer, sameUbo);
    this.syncTerrainSampler(uniformBuffer, subMesh, sameUbo);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFINITIONS,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: VERTEX_UPDATE_WORLDPOS,
        CUSTOM_VERTEX_MAIN_END: VERTEX_MAIN_END,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFINITIONS,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_DIFFUSE,
    };
  }

  override isReadyForSubMesh(): boolean {
    const ready = this.layers.isLoaded();
    if (ready && !this._material.isFrozen) this._material.freeze();
    return ready;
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
  const material = new StandardMaterial(`world-terrain-${look.id}`, scene, true);
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  TerrainSplatPlugin.attach(material, look, createLayers(scene, look, textureSize, anisotropy));
  return material;
}

const getPlugin = (material: StandardMaterial) =>
  material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');

export function setTerrainCarpetReach(material: StandardMaterial, reachM: number): void {
  const plugin = getPlugin(material);
  if (plugin) plugin.carpetReachM = reachM;
}

const finite = (v: number): number => (Number.isFinite(v) ? v : 0);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, finite(v)));

export function setTerrainCloudShadow(
  material: StandardMaterial,
  driftX: number,
  driftZ: number,
  coverStrength: number,
  sunHeightFactor: number,
): void {
  getPlugin(material)?.cloudShadow.set(
    finite(driftX),
    finite(driftZ),
    clamp01(coverStrength),
    clamp01(sunHeightFactor),
  );
}
