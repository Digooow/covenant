import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { Scene } from '@babylonjs/core/scene';
import {
  PAINTED_TERRAIN_LOOK,
  TERRAIN_LAYERS,
  TERRAIN_SPLAT_ATTRIBUTES,
} from './world-terrain-layers';
import {
  TERRAIN_CARPET,
  TERRAIN_TEXTURE_SIZES,
  TerrainSplatPlugin,
  createTerrainSplatMaterial,
  setTerrainCarpetReach,
  setTerrainCloudShadow,
} from './world-terrain-splat.material';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { type TerrainTextureArray, terrainTextureUrl } from './world-terrain-texture-array';

function fakeLayers(scene: Scene, loaded: () => boolean): TerrainTextureArray {
  return { texture: new Texture(null, scene), isLoaded: loaded };
}

function createTestScene(): { readonly scene: Scene; readonly dispose: () => void } {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

function pluginOf(scene: Scene, loaded: () => boolean = () => true): TerrainSplatPlugin | null {
  const material = createTerrainSplatMaterial(
    scene,
    TERRAIN_TEXTURE_SIZES.LITE,
    PAINTED_TERRAIN_LOOK,
    (target) => fakeLayers(target, loaded),
  );
  return material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat') ?? null;
}

describe('Terrain splat material', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('attaches the splat plugin with a matte white base', () => {
    const { scene, dispose } = createTestScene();
    const material = createTerrainSplatMaterial(
      scene,
      TERRAIN_TEXTURE_SIZES.FULL,
      PAINTED_TERRAIN_LOOK,
      (target) => fakeLayers(target, () => true),
    );
    expect(material.pluginManager?.getPlugin('TerrainSplat')).toBeInstanceOf(TerrainSplatPlugin);
    expect(material.specularColor.asArray()).toEqual([0, 0, 0]);
    dispose();
  });

  it('declares the three weight attributes, one array sampler, four tile uniforms and the carpet', () => {
    const { scene, dispose } = createTestScene();
    const plugin = pluginOf(scene);
    const attributes: string[] = [];
    const samplers: string[] = [];
    plugin?.getAttributes(attributes);
    plugin?.getSamplers(samplers);
    expect(attributes).toEqual(TERRAIN_SPLAT_ATTRIBUTES.map((attribute) => attribute.name));
    expect(samplers).toEqual(['terrainLayers', 'terrainNoiseLut', 'meadowTop']);
    expect(plugin?.getUniforms().ubo.map((uniform) => uniform.name)).toEqual([
      'terrainTilesA',
      'terrainTilesB',
      'terrainTilesC',
      'terrainTilesD',
      'terrainCarpet',
      'planetCurve',
      'cloudShadow',
      'meadowSun',
    ]);
    expect(plugin?.getUniforms().vertex).toContain('planetCurve');
    dispose();
  });

  it('paints a grass carpet on soil layers that takes over where the grass blades end', () => {
    const { scene, dispose } = createTestScene();
    const material = createTerrainSplatMaterial(
      scene,
      TERRAIN_TEXTURE_SIZES.LITE,
      PAINTED_TERRAIN_LOOK,
      (target) => fakeLayers(target, () => true),
    );
    const plugin = material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
    expect(plugin?.carpetReachM).toBe(TERRAIN_CARPET.DEFAULT_REACH_M);
    setTerrainCarpetReach(material, 130);
    expect(plugin?.carpetReachM).toBe(130);
    const fragment = plugin?.getCustomCode('fragment') ?? {};
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('terrainCarpetColor');
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).toContain('terrainCarpetMix');
    expect(TERRAIN_CARPET.LAYERS).not.toContain('caminho');
    expect(TERRAIN_CARPET.LAYERS).toContain('terra');
    expect(TERRAIN_CARPET.NEAR_SHARE).toBe(1);
    expect(TERRAIN_CARPET.FAR_SHARE).toBe(1);
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).not.toContain('terrainStrokeAt');
    expect(TERRAIN_CARPET.NEAR_SHADE).toBeLessThan(1);
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).toContain('terrainCarpetTone');
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).toContain('terrainGrassFar(');
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('float terrainValue(');
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).not.toContain('__GRASS_TEXTURE_START__');
    dispose();
  });

  it('blends every layer in the fragment shader and forwards the weights from the vertex', () => {
    const { scene, dispose } = createTestScene();
    const plugin = pluginOf(scene);
    const vertex = plugin?.getCustomCode('vertex') ?? {};
    const fragment = plugin?.getCustomCode('fragment') ?? {};
    for (const { varying } of TERRAIN_SPLAT_ATTRIBUTES) {
      expect(vertex['CUSTOM_VERTEX_MAIN_END']).toContain(varying);
    }
    expect(vertex['CUSTOM_VERTEX_UPDATE_WORLDPOS']).toContain('vTerrainFlatPos = worldPos.xyz;');
    expect(vertex['CUSTOM_VERTEX_UPDATE_WORLDPOS']).toContain('worldPos.y -=');
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('vTerrainFlatPos');
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).toContain(
      `float terrainWeights[${TERRAIN_LAYERS.length}]`,
    );
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('sampler2DArray');
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('uniform sampler2D terrainNoiseLut;');
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('textureLod(terrainNoiseLut,');
    dispose();
  });

  it('waits for the texture array before drawing and freezes once ready', () => {
    const { scene, dispose } = createTestScene();
    let loaded = false;
    const material = createTerrainSplatMaterial(
      scene,
      TERRAIN_TEXTURE_SIZES.LITE,
      PAINTED_TERRAIN_LOOK,
      (target) => fakeLayers(target, () => loaded),
    );
    const plugin = material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
    expect(plugin?.isReadyForSubMesh()).toBe(false);
    expect(material.isFrozen).toBe(false);
    loaded = true;
    expect(plugin?.isReadyForSubMesh()).toBe(true);
    expect(material.isFrozen).toBe(true);
    dispose();
  });

  it('forces GLSL on the terrain material so sampler2DArray stays compatible with WebGPU', () => {
    const { scene, dispose } = createTestScene();
    const material = createTerrainSplatMaterial(
      scene,
      TERRAIN_TEXTURE_SIZES.LITE,
      PAINTED_TERRAIN_LOOK,
      (target) => ({ texture: new Texture(null, target), isLoaded: () => true }),
    );
    expect(material.shaderLanguage).toBe(ShaderLanguage.GLSL);
    dispose();
  });

  it('points every layer at its own painted texture', () => {
    for (const layer of TERRAIN_LAYERS) {
      expect(terrainTextureUrl(PAINTED_TERRAIN_LOOK, layer)).toBe(
        `assets/game/textures/terrain/tex_terreno_${layer}.ktx2`,
      );
    }
  });

  it('defaults cloudShadow to off, clamps strengths, and substitutes clean GLSL', () => {
    const { scene, dispose } = createTestScene();
    const material = createTerrainSplatMaterial(
      scene,
      TERRAIN_TEXTURE_SIZES.LITE,
      PAINTED_TERRAIN_LOOK,
      (target) => fakeLayers(target, () => true),
    );
    const plugin = material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
    expect(plugin?.cloudShadow.asArray()).toEqual([0, 0, 0, 0]);
    setTerrainCloudShadow(material, 120, -45, 1.4, -0.2);
    expect(plugin?.cloudShadow.asArray()).toEqual([120, -45, 1, 0]);
    setTerrainCloudShadow(material, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, 0.65);
    expect(plugin?.cloudShadow.asArray()).toEqual([0, 0, 0, 0.65]);
    const fragment = plugin?.getCustomCode('fragment') ?? {};
    expect(fragment['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('float terrainCloudShadow(');
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).toContain('cloudShadow.z > 0.001');
    expect(fragment['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).not.toContain('__CLOUD_SHADOW_UNIFORM__');
    expect(plugin?.getUniforms().fragment).toContain('uniform vec4 cloudShadow;');
    dispose();
  });

  it('includes lossless shader math guards for snow, edge noise and shared distance/normal', () => {
    const { scene, dispose } = createTestScene();
    const plugin = pluginOf(scene);
    const defs = plugin?.getCustomCode('fragment')?.['CUSTOM_FRAGMENT_DEFINITIONS'] ?? '';
    const diffuse = plugin?.getCustomCode('fragment')?.['CUSTOM_FRAGMENT_UPDATE_DIFFUSE'] ?? '';
    expect(defs).toContain('if (position.y <= 720.0) return 0.0;');
    expect(defs).toContain('dot(w, vec4(1.0) - w) <= 0.0001');
    expect(defs).toContain('if (treeMask > 0.0)');
    expect(defs).toContain('if (mossAlt > 0.0)');
    expect(defs).toContain('if (grassAlt > 0.0)');
    expect(defs).toContain('if (veinFade > 0.0)');
    expect(defs).toContain('if (crackNearFade > 0.0)');
    expect(defs).toContain('scrubA > 0.0');
    expect(defs).toContain('dirtA > 0.0');
    expect(defs).toContain('if (dirt > 0.001)');
    const distCalls = diffuse.match(/distance\(vTerrainFlatPos, vEyePosition\.xyz\)/g) ?? [];
    expect(distCalls).toHaveLength(1);
    expect(diffuse).not.toContain('terrainNormal');
    expect(diffuse).toContain('terrainUp');
    expect(diffuse).toContain('vSplatEdge.w *= 1.0 - smoothstep(160.0, 420.0, terrainCamDist);');
    expect(defs).toContain('float scrubFade = 1.0 - smoothstep(3.5, 14.0, px);');
    expect(defs).toContain('float dirtFade = 1.0 - smoothstep(5.0, 20.0, px);');
    expect(defs).toContain('vec3 goldenWheat = vec3(0.84, 0.72, 0.32)');
    expect(defs).toContain('float mossFine = (1.0 - smoothstep(2.0, 8.0, px))');
    expect(defs).toContain('float clumpFine = (1.0 - smoothstep(2.2, 8.5, px))');
    dispose();
  });
});
