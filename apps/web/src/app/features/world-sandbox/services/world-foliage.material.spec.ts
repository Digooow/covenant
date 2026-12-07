import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Scene } from '@babylonjs/core/scene';
import { FOLIAGE_PALETTES, FOLIAGE_WIND, createFoliageMaterial } from './world-foliage.material';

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

describe('Foliage material', () => {
  it('creates a two-sided shader material with instancing and wind uniforms', () => {
    const { scene, dispose } = createTestScene();
    const material = createFoliageMaterial(scene, 'folha', null, FOLIAGE_PALETTES.leaf, 5);
    expect(material).toBeInstanceOf(ShaderMaterial);
    expect(material.backFaceCulling).toBe(false);
    expect(material.options.uniforms).toEqual(
      expect.arrayContaining(['world', 'time', 'wind', 'alphaCutoff']),
    );
    expect(material.options.samplers).toEqual(['leafTexture']);
    dispose();
  });

  it('keeps the alpha cutoff and the sway amplitude in a sane range', () => {
    expect(FOLIAGE_WIND.ALPHA_CUTOFF).toBeGreaterThan(0);
    expect(FOLIAGE_WIND.ALPHA_CUTOFF).toBeLessThan(1);
    expect(FOLIAGE_WIND.AMPLITUDE_M).toBeLessThan(0.2);
  });

  it('ticks the wind clock before each render and stops when disposed', async () => {
    const { scene, dispose } = createTestScene();
    const before = scene.onBeforeRenderObservable.observers.length;
    const material = createFoliageMaterial(scene, 'pinho', null, FOLIAGE_PALETTES.pine, 6);
    expect(scene.onBeforeRenderObservable.observers).toHaveLength(before + 1);
    material.dispose();
    await new Promise((settle) => setTimeout(settle, 0));
    expect(scene.onBeforeRenderObservable.observers).toHaveLength(before);
    dispose();
  });
});
