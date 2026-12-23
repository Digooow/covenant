import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Scene } from '@babylonjs/core/scene';
import { getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import { curvatureDropAt } from './world-curvature.model';
import {
  connectWaterSky,
  createFollowingWater,
  setWaterWind,
  waterSubdivisionsFor,
} from './world-water.view';

describe('água do mar (MEL-72)', () => {
  it('keeps the planet-curved water within a few centimetres of the curve between vertices', () => {
    const sizeM = 46_700;
    const subdivisions = waterSubdivisionsFor(sizeM, 80);
    const cellM = sizeM / subdivisions;
    // A corda entre dois vértices fica abaixo da curva em lado²/(8·raio) = queda(lado)/4.
    const sagM = curvatureDropAt(cellM) / 4;
    expect(subdivisions).toBeGreaterThan(80);
    expect(sagM).toBeLessThan(0.05);
    expect(waterSubdivisionsFor(420, 80)).toBe(80);
  });

  it('usa o material próprio e recebe o céu e o vento', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const water = createFollowingWater(scene, getWorldMapLayout('atlas'), 2_000, 16);
    const material = scene.getMaterialByName('world-water-mat');
    expect(material).toBeInstanceOf(ShaderMaterial);
    expect((material as ShaderMaterial).options.needAlphaBlending).toBe(true);
    connectWaterSky(scene, createAtmosphereLuts(scene, 'lite'));
    setWaterWind(scene, { dirX: 0, dirZ: 1, speedMps: 12 });
    setWaterWind(scene, null);
    water.follow(10, 20);
    water.dispose();
    expect(scene.getMaterialByName('world-water-mat')).toBeNull();
    scene.dispose();
    engine.dispose();
  });
});
