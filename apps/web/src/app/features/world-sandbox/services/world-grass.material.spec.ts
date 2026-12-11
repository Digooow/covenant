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

const NEAR = {
  name: 'world-grass-field',
  fade: [-2, -1, 32, 40],
  edgeBlend: false,
  flowerKit: false,
} as const;

describe('Grass material', () => {
  it('creates a two-sided instanced grass shader with wind, fade and fog uniforms', () => {
    const { scene, dispose } = createTestScene();
    const material = createGrassMaterial(scene, NEAR);
    expect(material).toBeInstanceOf(ShaderMaterial);
    expect(material.backFaceCulling).toBe(false);
    expect(material.options.attributes).toContain('tint');
    expect(material.options.uniforms).toEqual(
      expect.arrayContaining(['time', 'fade', 'edgeBlend', 'fogDensity', 'groundColor']),
    );
    expect(material.options.attributes).not.toContain('uv2');
    dispose();
  });

  it('reads the species id from uv2 only in the flower kit', () => {
    const { scene, dispose } = createTestScene();
    const material = createGrassMaterial(scene, { ...NEAR, flowerKit: true });
    expect(material.options.attributes).toContain('uv2');
    expect(material.options.defines).toContain('#define FLOWER_KIT');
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
    const material = createGrassMaterial(scene, NEAR);
    expect(scene.onBeforeRenderObservable.observers).toHaveLength(before + 1);
    material.dispose();
    await new Promise((settle) => setTimeout(settle, 0));
    expect(scene.onBeforeRenderObservable.observers).toHaveLength(before);
    dispose();
  });
});
