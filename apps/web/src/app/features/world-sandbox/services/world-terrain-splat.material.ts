import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';

export const TERRAIN_SPLAT_ATTRIBUTE = 'splat';
export const TERRAIN_TINT_ATTRIBUTE = 'terrainTint';
const TERRAIN_PLUGIN_PRIORITY = 200;

export const TERRAIN_LAYERS = ['grama', 'terra', 'rocha', 'areia', 'caminho'] as const;
export type TerrainLayer = (typeof TERRAIN_LAYERS)[number];

export interface TerrainLook {
  readonly id: string;
  readonly textureRoot: string;
  readonly tileMetres: Readonly<Record<TerrainLayer, number>>;
}

export const PAINTED_TERRAIN_LOOK: TerrainLook = {
  id: 'pintado',
  textureRoot: 'assets/game/textures/terrain',
  tileMetres: { grama: 5, terra: 4.5, rocha: 7, areia: 5, caminho: 4 },
};

const TERRAIN_TEXTURE_FORMAT = 'webp';
const TERRAIN_ANISOTROPY = 8;

const SAMPLER_NAMES: Readonly<Record<TerrainLayer, string>> = {
  grama: 'terrainGrassSampler',
  terra: 'terrainDirtSampler',
  rocha: 'terrainRockSampler',
  areia: 'terrainSandSampler',
  caminho: 'terrainPathSampler',
};

class TerrainSplatDefines extends MaterialDefines {
  TERRAIN_SPLAT = false;
}

const FRAGMENT_DEFINITIONS = `
varying vec4 vSplat;
varying vec3 vTerrainTint;
uniform sampler2D terrainGrassSampler;
uniform sampler2D terrainDirtSampler;
uniform sampler2D terrainRockSampler;
uniform sampler2D terrainSandSampler;
uniform sampler2D terrainPathSampler;
vec3 terrainTile(sampler2D layer, vec2 coords, float tileMetres) {
  vec2 uv = coords / tileMetres;
  vec2 far = mat2(0.8, -0.6, 0.6, 0.8) * coords / (tileMetres * 3.7) + 0.37;
  return mix(texture2D(layer, uv).rgb, texture2D(layer, far).rgb, 0.35);
}
vec3 terrainTriplanar(sampler2D layer, vec3 position, vec3 normal, float tileMetres) {
  vec3 weights = pow(abs(normal), vec3(4.0));
  weights /= weights.x + weights.y + weights.z;
  return texture2D(layer, position.zy / tileMetres).rgb * weights.x
    + terrainTile(layer, position.xz, tileMetres) * weights.y
    + texture2D(layer, position.xy / tileMetres).rgb * weights.z;
}
`;

const FRAGMENT_DIFFUSE = `
#ifdef TERRAIN_SPLAT
float terrainGrassWeight = clamp(1.0 - vSplat.x - vSplat.y - vSplat.z - vSplat.w, 0.0, 1.0);
vec3 terrainGrass = terrainTile(terrainGrassSampler, vPositionW.xz, terrainTileMetres.x) * vTerrainTint;
vec3 terrainDirt = terrainTile(terrainDirtSampler, vPositionW.xz, terrainTileMetres.y);
vec3 terrainRock = terrainTriplanar(terrainRockSampler, vPositionW, normalize(vNormalW), terrainTileMetres.z);
vec3 terrainSand = terrainTile(terrainSandSampler, vPositionW.xz, terrainTileMetres.w);
vec3 terrainPath = terrainTile(terrainPathSampler, vPositionW.xz, terrainPathTileMetres);
baseColor.rgb = terrainGrass * terrainGrassWeight + terrainDirt * vSplat.x + terrainRock * vSplat.y
  + terrainSand * vSplat.z + terrainPath * vSplat.w;
#endif
`;

export class TerrainSplatPlugin extends MaterialPluginBase {
  private readonly textures: ReadonlyMap<TerrainLayer, Texture>;

  constructor(
    material: StandardMaterial,
    private readonly look: TerrainLook,
  ) {
    super(material, 'TerrainSplat', TERRAIN_PLUGIN_PRIORITY, { TERRAIN_SPLAT: false });
    this.textures = loadLayerTextures(material.getScene(), look);
    this._enable(true);
  }

  static attach(material: StandardMaterial, look: TerrainLook): TerrainSplatPlugin {
    return new TerrainSplatPlugin(material, look);
  }

  override getClassName(): string {
    return 'TerrainSplatPlugin';
  }

  override prepareDefines(defines: MaterialDefines): void {
    (defines as unknown as TerrainSplatDefines).TERRAIN_SPLAT = true;
  }

  override getAttributes(attributes: string[]): void {
    attributes.push(TERRAIN_SPLAT_ATTRIBUTE, TERRAIN_TINT_ATTRIBUTE);
  }

  override getSamplers(samplers: string[]): void {
    samplers.push(...Object.values(SAMPLER_NAMES));
  }

  override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [
        { name: 'terrainTileMetres', size: 4, type: 'vec4' },
        { name: 'terrainPathTileMetres', size: 1, type: 'float' },
      ],
      fragment: 'uniform vec4 terrainTileMetres;\nuniform float terrainPathTileMetres;',
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const tiles = this.look.tileMetres;
    uniformBuffer.updateFloat4(
      'terrainTileMetres',
      tiles.grama,
      tiles.terra,
      tiles.rocha,
      tiles.areia,
    );
    uniformBuffer.updateFloat('terrainPathTileMetres', tiles.caminho);
    for (const [layer, texture] of this.textures) {
      uniformBuffer.setTexture(SAMPLER_NAMES[layer], texture);
    }
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 ${TERRAIN_SPLAT_ATTRIBUTE};\nattribute vec3 ${TERRAIN_TINT_ATTRIBUTE};\nvarying vec4 vSplat;\nvarying vec3 vTerrainTint;`,
        CUSTOM_VERTEX_MAIN_END: `vSplat = ${TERRAIN_SPLAT_ATTRIBUTE};\nvTerrainTint = ${TERRAIN_TINT_ATTRIBUTE};`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFINITIONS,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_DIFFUSE,
    };
  }

  override isReadyForSubMesh(): boolean {
    return [...this.textures.values()].every((texture) => texture.isReady());
  }

  override dispose(): void {
    for (const texture of this.textures.values()) texture.dispose();
  }
}

function loadLayerTextures(scene: Scene, look: TerrainLook): ReadonlyMap<TerrainLayer, Texture> {
  return new Map(
    TERRAIN_LAYERS.map((layer) => {
      const texture = new Texture(
        `${look.textureRoot}/tex_terreno_${layer}.${TERRAIN_TEXTURE_FORMAT}`,
        scene,
      );
      texture.anisotropicFilteringLevel = TERRAIN_ANISOTROPY;
      return [layer, texture] as const;
    }),
  );
}

export function createTerrainSplatMaterial(
  scene: Scene,
  look: TerrainLook = PAINTED_TERRAIN_LOOK,
): StandardMaterial {
  const material = new StandardMaterial(`world-terrain-${look.id}`, scene);
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  TerrainSplatPlugin.attach(material, look);
  return material;
}
