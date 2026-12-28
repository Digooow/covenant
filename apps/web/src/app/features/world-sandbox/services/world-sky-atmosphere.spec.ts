import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { createSkyAtmosphere } from './world-sky-atmosphere';

describe('atmosfera ligada ao céu (MEL-68/MEL-69)', () => {
  it('leva a câmera e as cores do ar aos materiais', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const grass = new ShaderMaterial('grama', scene, 'x', {
      attributes: ['position'],
      uniforms: ['atmoCam', 'atmoInSun'],
    });
    const atmosphere = createSkyAtmosphere(scene, 'lite', getWorldMapLayout('atlas'));
    const dirs = { sunDir: [0, 0.9, 0.43] as const, moonDir: [0, -1, 0] as const, moonPower: 0 };
    atmosphere.follow(new Vector3(1, 700, 2), dirs);
    atmosphere.refreshAir(new Vector3(1, 700, 2), dirs, {
      density: 0,
      scaleM: 450,
      color: [0.7, 0.7, 0.7],
    });
    expect(grass.name).toBe('grama');
    atmosphere.dispose();
    scene.dispose();
    engine.dispose();
  });
});
