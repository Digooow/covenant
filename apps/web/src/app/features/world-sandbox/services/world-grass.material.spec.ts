import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { Effect } from '@babylonjs/core/Materials/effect';
import { HORIZON_GRASS_PROFILES } from './world-ground-cover.model';
import { GRASS_GROUND_MERGE } from './world-ground-tone';
import {
  createGrassMaterial,
  createLightShaftMaterial,
  setGrassWindBend,
} from './world-grass.material';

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
      expect.arrayContaining(['time', 'fade', 'focusPos', 'edgeBlend', 'fogDensity']),
    );
    expect(material.options.attributes).not.toContain('uv2');
    dispose();
  });

  it('binds focusPos from the camera target so grass rings center on the player', () => {
    const { scene, dispose } = createTestScene();
    const camera = new ArcRotateCamera('seguir', 0, 1, 25, new Vector3(12, 2, -8), scene);
    scene.activeCamera = camera;
    const material = createGrassMaterial(scene, NEAR);
    const setVector3 = vi.spyOn(material, 'setVector3');
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(setVector3).toHaveBeenCalledWith('focusPos', camera.getTarget());
    dispose();
  });

  it('reads the species id from uv2 only in the flower kit', () => {
    const { scene, dispose } = createTestScene();
    const material = createGrassMaterial(scene, { ...NEAR, flowerKit: true });
    expect(material.options.attributes).toContain('uv2');
    expect(material.options.defines).toContain('#define FLOWER_KIT');
    dispose();
  });

  it('calms the wind only on the stiff ground-cover kit', () => {
    const { scene, dispose } = createTestScene();
    const stiff = createGrassMaterial(scene, { ...NEAR, name: 'world-ground-weeds', stiff: true });
    const loose = createGrassMaterial(scene, NEAR);
    expect(stiff.options.defines).toContain('#define STIFF_SWAY');
    expect(loose.options.defines).not.toContain('#define STIFF_SWAY');
    dispose();
  });

  it('works out the fog once per vertex, not once per grass pixel', () => {
    const { scene, dispose } = createTestScene();
    createGrassMaterial(scene, NEAR);
    const vertex = Effect.ShadersStore['covenantGrassVertexShader'] ?? '';
    const fragment = Effect.ShadersStore['covenantGrassFragmentShader'] ?? '';
    expect(vertex).toContain('atmoFogTerms(worldPos.xyz, vFogKeep, vFogAdd)');
    expect(fragment).toContain('color * vFogKeep + vFogAdd');
    expect(fragment).not.toContain('atmoFogFlat');
    dispose();
  });

  it('ends far blades in the same colour as the ground below them, dry share included', () => {
    const { scene, dispose } = createTestScene();
    createGrassMaterial(scene, NEAR);
    const fragment = Effect.ShadersStore['covenantGrassFragmentShader'] ?? '';
    expect(fragment).toContain('groundToneAt(vRoot, dryShare, vDist)');
    expect(fragment).toContain('meadowLight(vAt, dryShare, vDist, groundSun.xy)');
    expect(fragment).toContain('dryShare = clamp(vTint.a - 1.0, 0.0, 1.0)');
    expect(fragment).toContain(
      `smoothstep(${GRASS_GROUND_MERGE.MERGE_START_M.toFixed(1)}, ${GRASS_GROUND_MERGE.MERGE_END_M.toFixed(1)}, vDist)`,
    );
    expect(fragment).not.toMatch(/__[A-Z]/);
    dispose();
  });

  it('keeps the grass still and bends it only through the wind hook', () => {
    const { scene, dispose } = createTestScene();
    const material = createGrassMaterial(scene, NEAR);
    const vertex = Effect.ShadersStore['covenantGrassVertexShader'] ?? '';
    expect(vertex).toContain('windBend');
    // Sem balanço próprio: só o vento global (windBend) e a passagem dos atores movem a grama.
    expect(vertex).not.toMatch(/sin\(time/);
    expect(material.options.uniforms).toEqual(
      expect.arrayContaining(['windBend', 'windGust', 'grassActors']),
    );
    const setVector2 = vi.spyOn(material, 'setVector2');
    setGrassWindBend(material, 0.2, -0.1);
    expect(setVector2).toHaveBeenCalledWith(
      'windBend',
      expect.objectContaining({ x: 0.2, y: -0.1 }),
    );
    dispose();
  });

  it('fades the fine close grass by camera distance and widens blades around their own axis', () => {
    const { scene, dispose } = createTestScene();
    const close = createGrassMaterial(scene, { ...NEAR, fadeByCamera: true, bladeWidthM: 0.02 });
    const plain = createGrassMaterial(scene, NEAR);
    expect(close.options.defines).toContain('#define CAMERA_FADE');
    expect(close.options.defines).toContain('#define BLADE_PIVOT');
    expect(close.options.attributes).toContain('uv2');
    expect(close.options.uniforms).toEqual(expect.arrayContaining(['pixelSpan', 'bladeWidth']));
    expect(plain.options.defines).not.toContain('#define BLADE_PIVOT');
    expect(plain.options.attributes).not.toContain('uv2');
    dispose();
  });

  it('disables the actor-bend loop on outer grass rings while keeping it on near rings', () => {
    const { scene, dispose } = createTestScene();
    const near = createGrassMaterial(scene, NEAR);
    const far = createGrassMaterial(scene, { ...NEAR, name: 'world-grass-far', withActors: false });
    expect(near.options.defines).toContain('#define WITH_ACTORS');
    expect(far.options.defines).not.toContain('#define WITH_ACTORS');
    dispose();
  });

  it('widens distant blades around their own axis instead of stretching the whole tuft', () => {
    const { scene, dispose } = createTestScene();
    createGrassMaterial(scene, NEAR);
    const vertex = Effect.ShadersStore['covenantGrassVertexShader'] ?? '';
    expect(vertex).not.toContain('farSpread');
    expect(vertex).toContain('local.xz = uv2 + (local.xz - uv2) * pixelWiden');
    expect(vertex).not.toContain('local.y *= shrink');
    expect(vertex).not.toContain('pick >= presence');
    expect(vertex).not.toContain('gl_Position = vec4(2.0');
    expect(vertex).toContain('ringEdge');
    expect(HORIZON_GRASS_PROFILES.ultra.radiusM).toBeGreaterThanOrEqual(180);
    dispose();
  });

  it('draws light shafts additively without writing depth', () => {
    const { scene, dispose } = createTestScene();
    const material = createLightShaftMaterial(scene);
    expect(material.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(material.disableDepthWrite).toBe(true);
    dispose();
  });

  it('uses soft-toon warm/cool shading, deeper root AO and vertex backlight on near grass', () => {
    const { scene, dispose } = createTestScene();
    createGrassMaterial(scene, NEAR);
    const vertex = Effect.ShadersStore['covenantGrassVertexShader'] ?? '';
    const fragment = Effect.ShadersStore['covenantGrassFragmentShader'] ?? '';
    expect(vertex).toContain('vBackLit = clamp(dot(toFrag / distLen, -sunDirection), 0.0, 1.0);');
    expect(fragment).toContain('vec3(0.68, 0.82, 0.94)');
    expect(fragment).toContain('mix(0.74, 1.04, smoothstep(0.0, 0.52, h))');
    expect(fragment).toContain('b2 * b2 * tipH');
    expect(fragment).not.toContain('pow(vBackLit');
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
