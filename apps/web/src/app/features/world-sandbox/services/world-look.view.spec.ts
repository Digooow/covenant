import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import { WORLD_LOOK, applyWorldHaze, applyWorldLook } from './world-look.view';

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
  it('adds an exponential haze on balanced and ultra only', () => {
    const { scene, dispose } = createTestScene();
    scene.fogMode = Scene.FOGMODE_LINEAR;
    applyWorldHaze(scene, 'lite');
    expect(scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    applyWorldHaze(scene, 'ultra');
    expect(scene.fogMode).toBe(Scene.FOGMODE_EXP);
    expect(scene.fogDensity).toBe(WORLD_LOOK.HAZE_DENSITY);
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
    expect(defaults.imageProcessing.toneMappingEnabled).toBe(false);
    look.dispose();
    expect(scene.postProcessRenderPipelineManager.supportedPipelines).toHaveLength(0);
    dispose();
  });
});
