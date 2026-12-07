import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import {
  PAINTED_TERRAIN_LOOK,
  TERRAIN_LAYERS,
  TERRAIN_SPLAT_ATTRIBUTE,
  TERRAIN_TINT_ATTRIBUTE,
  TerrainSplatPlugin,
  createTerrainSplatMaterial,
} from './world-terrain-splat.material';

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

describe('Terrain splat material', () => {
  it('attaches the splat plugin with one texture per ground layer', () => {
    const { scene, dispose } = createTestScene();
    const material = createTerrainSplatMaterial(scene);
    const plugin = material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
    expect(plugin).toBeInstanceOf(TerrainSplatPlugin);
    const textures = scene.textures.map((texture) => texture.name);
    for (const layer of TERRAIN_LAYERS) {
      expect(textures.some((name) => name.endsWith(`/tex_terreno_${layer}.webp`))).toBe(true);
    }
    expect(material.specularColor.asArray()).toEqual([0, 0, 0]);
    dispose();
  });

  it('declares the splat attribute, the five samplers and the shader hooks', () => {
    const { scene, dispose } = createTestScene();
    const material = createTerrainSplatMaterial(scene, PAINTED_TERRAIN_LOOK);
    const plugin = material.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
    const attributes: string[] = [];
    const samplers: string[] = [];
    plugin?.getAttributes(attributes);
    plugin?.getSamplers(samplers);
    expect(attributes).toEqual([TERRAIN_SPLAT_ATTRIBUTE, TERRAIN_TINT_ATTRIBUTE]);
    expect(samplers).toHaveLength(TERRAIN_LAYERS.length);
    expect(plugin?.getCustomCode('vertex')?.['CUSTOM_VERTEX_MAIN_END']).toContain('vSplat');
    expect(plugin?.getCustomCode('fragment')?.['CUSTOM_FRAGMENT_UPDATE_DIFFUSE']).toContain(
      'terrainGrassWeight',
    );
    expect(plugin?.getUniforms().ubo.map((uniform) => uniform.name)).toEqual([
      'terrainTileMetres',
      'terrainPathTileMetres',
    ]);
    dispose();
  });
});
