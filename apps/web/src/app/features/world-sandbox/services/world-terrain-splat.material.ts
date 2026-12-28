import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { attachVistaGround } from '../vista/vista-ground.plugin';
import {
  PLANET_CURVE_GLSL_UNIFORM,
  PLANET_CURVE_UNIFORM,
  readSceneCurveVector,
} from './world-curvature.model';
import { createPeriodicNoise2DLut } from './world-cloud-noise-lut.view';
import { groundLightOf } from './world-ground-light';
import { MEADOW_SAMPLER, meadowTextureOf } from './world-meadow-top';
import { NOISE_SAMPLER } from './world-ground-tone';
import {
  CARPET_UNIFORM,
  CLOUD_SHADOW_UNIFORM,
  MEADOW_SUN_UNIFORM,
  FLOATS_PER_VEC4,
  TERRAIN_CARPET,
  TERRAIN_FRAGMENT_CODE,
  TERRAIN_SAMPLER,
  TERRAIN_VERTEX_CODE,
  TILE_UNIFORMS,
} from './world-terrain-splat-code.util';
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

export { TERRAIN_CARPET } from './world-terrain-splat-code.util';

export const TERRAIN_TEXTURE_SIZES = { FULL: 1024, BALANCED: 512, LITE: 512 } as const;
export const TERRAIN_ANISOTROPY = { ultra: 16, balanced: 8, lite: 4 } as const;

const TERRAIN_PLUGIN_PRIORITY = 200;

export class TerrainSplatPlugin extends MaterialPluginBase {
  private readonly hostScene: Scene;
  private readonly layers: TerrainTextureArray;
  private readonly noiseLut: ReturnType<typeof createPeriodicNoise2DLut>;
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
    this.noiseLut = createPeriodicNoise2DLut(this.hostScene);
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
    samplers.push(TERRAIN_SAMPLER, NOISE_SAMPLER, MEADOW_SAMPLER);
  }

  override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    vertex: string;
    fragment: string;
  } {
    return {
      ubo: [
        ...TILE_UNIFORMS,
        CARPET_UNIFORM,
        PLANET_CURVE_UNIFORM,
        CLOUD_SHADOW_UNIFORM,
        MEADOW_SUN_UNIFORM,
      ].map((name) => ({ name, size: FLOATS_PER_VEC4, type: 'vec4' })),
      vertex: PLANET_CURVE_GLSL_UNIFORM,
      fragment: [...TILE_UNIFORMS, CARPET_UNIFORM, CLOUD_SHADOW_UNIFORM, MEADOW_SUN_UNIFORM]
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
    uniformBuffer.setTexture(NOISE_SAMPLER, this.noiseLut);
    uniformBuffer.setTexture(MEADOW_SAMPLER, meadowTextureOf(this.hostScene));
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
    const { sun } = groundLightOf(this.hostScene);
    uniformBuffer.updateFloat4(MEADOW_SUN_UNIFORM, sun.x, sun.y, 0, 0);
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
    return shaderType === 'vertex' ? TERRAIN_VERTEX_CODE : TERRAIN_FRAGMENT_CODE;
  }

  override isReadyForSubMesh(): boolean {
    const ready = this.layers.isLoaded();
    if (ready && !this._material.isFrozen) this._material.freeze();
    return ready;
  }

  override dispose(): void {
    this.layers.texture.dispose();
    this.noiseLut.dispose();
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
  attachVistaGround(material);
  return material;
}

const getPlugin = (material: StandardMaterial) =>
  material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');

export function setTerrainCarpetReach(material: StandardMaterial, reachM: number): void {
  const plugin = getPlugin(material);
  if (plugin) plugin.carpetReachM = reachM;
}

export function setTerrainCloudShadow(
  material: StandardMaterial,
  driftX: number,
  driftZ: number,
  coverStrength: number,
  sunHeightFactor: number,
): void {
  const f = (v: number): number => (Number.isFinite(v) ? v : 0);
  const c = (v: number): number => Math.min(1, Math.max(0, f(v)));
  const shadow = getPlugin(material)?.cloudShadow;
  if (!shadow) return;
  shadow.set(f(driftX), f(driftZ), c(coverStrength), c(sunHeightFactor));
  groundLightOf(material.getScene()).cloud.copyFrom(shadow);
}
