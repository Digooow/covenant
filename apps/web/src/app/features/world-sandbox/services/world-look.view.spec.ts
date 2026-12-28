import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import { worldEngineSettings } from './world-engine-backend';
import { applyWorldHaze, applyWorldLook } from './world-look.view';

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

describe('World look', () => {
  it('switches to exponential haze when positive and disables fog completely when zero', () => {
    const { scene, dispose } = createTestScene();
    scene.fogMode = Scene.FOGMODE_LINEAR;
    applyWorldHaze(scene, 0.0014);
    expect(scene.fogMode).toBe(Scene.FOGMODE_EXP);
    expect(scene.fogDensity).toBeCloseTo(0.0014, 6);
    applyWorldHaze(scene, 0);
    expect(scene.fogMode).toBe(Scene.FOGMODE_NONE);
    expect(scene.fogDensity).toBe(0);
    dispose();
  });

  it('keeps lite free of post-processing', () => {
    const { scene, dispose } = createTestScene();
    const camera = new ArcRotateCamera('cam', 0, 1, 9, Vector3.Zero(), scene);
    applyWorldLook(scene, camera, 'lite');
    expect(scene.postProcessRenderPipelineManager?.supportedPipelines ?? []).toHaveLength(0);
    dispose();
  });

  it('adds the colour pipeline without bloom or HDR on balanced and removes it on dispose', () => {
    const { scene, dispose } = createTestScene();
    const camera = new ArcRotateCamera('cam', 0, 1, 9, Vector3.Zero(), scene);
    const look = applyWorldLook(scene, camera, 'balanced');
    const [pipeline] = scene.postProcessRenderPipelineManager.supportedPipelines;
    expect(pipeline).toBeInstanceOf(DefaultRenderingPipeline);
    const defaults = pipeline as DefaultRenderingPipeline;
    expect(defaults.bloomEnabled).toBe(false);
    expect(defaults.fxaaEnabled).toBe(false);
    expect(defaults.imageProcessing.toneMappingEnabled).toBe(true);
    expect(defaults.imageProcessing.toneMappingType).toBe(
      ImageProcessingConfiguration.TONEMAPPING_ACES,
    );
    // Sem passe próprio, só a tela pode alisar as bordas: ela precisa pedir antisserrilhado.
    expect(camera._postProcesses.filter(Boolean)).toHaveLength(0);
    expect(worldEngineSettings('balanced', false).antialias).toBe(true);
    expect(worldEngineSettings('ultra', false).antialias).toBe(true);
    look.dispose();
    expect(scene.postProcessRenderPipelineManager.supportedPipelines).toHaveLength(0);
    dispose();
  });
});
