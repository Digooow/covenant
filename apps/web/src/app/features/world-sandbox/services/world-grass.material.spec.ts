import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Scene } from '@babylonjs/core/scene';
import { createGrassMaterial, createLightShaftMaterial } from './world-grass.material';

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

describe('Grass material', () => {
  it('creates a two-sided instanced grass shader with wind, fade and fog uniforms', () => {
    const { scene, dispose } = createTestScene();
    const material = createGrassMaterial(scene, 40);
    expect(material).toBeInstanceOf(ShaderMaterial);
    expect(material.backFaceCulling).toBe(false);
    expect(material.options.attributes).toContain('tint');
    expect(material.options.uniforms).toEqual(
      expect.arrayContaining(['time', 'fade', 'fogDensity', 'groundColor']),
    );
    dispose();
  });

  it('draws light shafts additively without writing depth', () => {
    const { scene, dispose } = createTestScene();
    const material = createLightShaftMaterial(scene);
    expect(material.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(material.disableDepthWrite).toBe(true);
    dispose();
  });

  it('stops ticking when disposed', async () => {
    const { scene, dispose } = createTestScene();
    const before = scene.onBeforeRenderObservable.observers.length;
    const material = createGrassMaterial(scene, 20);
    expect(scene.onBeforeRenderObservable.observers).toHaveLength(before + 1);
    material.dispose();
    await new Promise((settle) => setTimeout(settle, 0));
    expect(scene.onBeforeRenderObservable.observers).toHaveLength(before);
    dispose();
  });
});
