import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { bindLeafCoverage, hasLeafCoverage } from './world-leaf-coverage.view';

function sceneWithSamples(samples: number) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  Object.defineProperty(engine, 'currentSampleCount', { value: samples });
  const setCoverage = vi.fn();
  Object.assign(engine, { setAlphaToCoverage: setCoverage });
  return {
    scene,
    setCoverage,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('bindLeafCoverage', () => {
  it('turns coverage on for the opaque leaves and off before the transparent meshes', () => {
    const { scene, setCoverage, dispose } = sceneWithSamples(4);
    const coverage = bindLeafCoverage(scene);
    expect(hasLeafCoverage(scene)).toBe(true);
    scene.onBeforeDrawPhaseObservable.notifyObservers(scene);
    expect(setCoverage).toHaveBeenLastCalledWith(true);
    scene.renderingManager.getRenderingGroup(0).onBeforeTransparentRendering();
    expect(setCoverage).toHaveBeenLastCalledWith(false);
    coverage.dispose();
    setCoverage.mockClear();
    scene.onBeforeDrawPhaseObservable.notifyObservers(scene);
    expect(setCoverage).not.toHaveBeenCalled();
    dispose();
  });

  it('stays out of the way when the screen has a single sample', () => {
    const { scene, setCoverage, dispose } = sceneWithSamples(1);
    const coverage = bindLeafCoverage(scene);
    expect(hasLeafCoverage(scene)).toBe(false);
    scene.onBeforeDrawPhaseObservable.notifyObservers(scene);
    coverage.dispose();
    expect(setCoverage).not.toHaveBeenCalled();
    dispose();
  });
});
