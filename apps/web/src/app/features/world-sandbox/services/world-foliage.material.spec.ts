import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Scene } from '@babylonjs/core/scene';
import {
  FOLIAGE_PALETTES,
  FOLIAGE_SIGHT,
  FOLIAGE_WIND,
  OPAQUE_FAR_DEFINE,
  createFoliageMaterial,
  createPaintedFoliageMaterial,
  setFoliageFadeRange,
} from './world-foliage.material';
import foliageData from './world-foliage-shaders.data.json';
import { PAINTED_TREE_LOOK } from './world-foliage.shader';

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
    expect(FOLIAGE_WIND.AMPLITUDE_M).toBe(0);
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

  it('opens a soft sight line between the camera and the player through leaves', () => {
    expect(FOLIAGE_SIGHT.CLEAR_INNER_M).toBeLessThan(FOLIAGE_SIGHT.CLEAR_OUTER_M);
    expect(FOLIAGE_SIGHT.CAMERA_INNER_M).toBeLessThan(FOLIAGE_SIGHT.CAMERA_OUTER_M);
    const { scene, dispose } = createTestScene();
    const camera = new ArcRotateCamera('seguir', 0, 1, 10, new Vector3(4, 1, 2), scene);
    scene.activeCamera = camera;
    const material = createFoliageMaterial(scene, 'copa', null, FOLIAGE_PALETTES.leaf, 7, 0.6);
    const setVector3 = vi.spyOn(material, 'setVector3');
    expect(material.options.uniforms).toEqual(
      expect.arrayContaining(['cameraPos', 'focusPos', 'sight', 'detail']),
    );
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(setVector3).toHaveBeenCalledWith('focusPos', camera.getTarget());
    expect(setVector3).toHaveBeenCalledWith('cameraPos', camera.globalPosition);
    dispose();
  });

  it('keeps the texture colour on painted trees with a calmer sway and a per-tree tint', () => {
    const { scene, dispose } = createTestScene();
    const leaf = createFoliageMaterial(scene, 'folha', null, FOLIAGE_PALETTES.leaf, 6);
    const tree = createPaintedFoliageMaterial(scene, 'arvore', null, 6);
    expect(tree.options.uniforms).toEqual(
      expect.arrayContaining(['painted', 'tintSpread', 'fadeRange', 'fogColor', 'fogDensity']),
    );
    const sway = (material: ShaderMaterial): number => material['_vectors3']['wind'].y;
    expect(sway(tree)).toBeCloseTo(sway(leaf) * PAINTED_TREE_LOOK.WIND_SHARE, 5);
    expect(tree['_vectors3']['painted'].x).toBe(1);
    expect(leaf['_vectors3']['painted'].x).toBe(0);
    expect(PAINTED_TREE_LOOK.TINT_SPREAD).toBeLessThan(0.3);
    setFoliageFadeRange(tree, 80, 120);
    expect(tree['_vectors2']['fadeRange']).toEqual(new Vector2(80, 120));
    dispose();
  });

  it('brightens a dark tree texture by its gain so every species sits in the same tone', () => {
    const { scene, dispose } = createTestScene();
    const plain = createPaintedFoliageMaterial(scene, 'clara', null, 6);
    const dark = createPaintedFoliageMaterial(scene, 'escura', null, 6, 1.5);
    const painted = (material: ShaderMaterial) => material['_vectors3']['painted'];
    expect(painted(plain).y).toBeCloseTo(PAINTED_TREE_LOOK.SHADE_FLOOR, 5);
    expect(painted(dark).y).toBeCloseTo(PAINTED_TREE_LOOK.SHADE_FLOOR * 1.5, 5);
    expect(painted(dark).z).toBeCloseTo(PAINTED_TREE_LOOK.SUN_GAIN * 1.5, 5);
    dispose();
  });

  it('adds OPAQUE_FAR define on mid/far painted trees so hardware Early-Z stays active', () => {
    const { scene, dispose } = createTestScene();
    const near = createPaintedFoliageMaterial(scene, 'perto', null, 18);
    const far = createPaintedFoliageMaterial(scene, 'longe', null, 18, 1, { opaqueFar: true });
    expect(near.options.defines).not.toContain(OPAQUE_FAR_DEFINE);
    expect(far.options.defines).toContain(OPAQUE_FAR_DEFINE);
    dispose();
  });

  it('uses squared focus distance and pow-free backlight terms in foliage shaders', () => {
    const vertex = foliageData.vertex.join('\n');
    const fragment = foliageData.fragment.join('\n');
    expect(vertex).not.toContain('distance(seed, focusPos.xz)');
    expect(vertex).toContain('dot(dFocus, dFocus) > fadeRange.y * fadeRange.y');
    expect(fragment).not.toContain('pow(backLit, 6.0)');
    expect(fragment).not.toContain('pow(shellBack, 5.0)');
  });
});
