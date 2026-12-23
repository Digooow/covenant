import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import { createWorldSkyDome, skyQualityDefines } from './world-sky-dome.view';
import { SKY_MOON, createWorldSkyMoon } from './world-sky-moon.view';
import {
  createWorldSkyStars,
  starBrightness,
  starColor,
  starFrameMatrix,
} from './world-sky-stars.view';

describe('céu real: domo, estrelas e lua', () => {
  const disposables: (() => void)[] = [];
  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  function scene(): Scene {
    const engine = new NullEngine();
    const created = new Scene(engine);
    disposables.push(() => {
      created.dispose();
      engine.dispose();
    });
    return created;
  }

  it('escolhe a qualidade do domo pelo nível de hardware', () => {
    expect(skyQualityDefines('ultra')).toContain('#define CLOUD_OCTAVES 5');
    expect(skyQualityDefines('lite')).toContain('#define CLOUD_OCTAVES 3');
  });

  it('cria o domo e passa o quadro aos uniforms', () => {
    const created = scene();
    const dome = createWorldSkyDome(
      created,
      1000,
      'balanced',
      createAtmosphereLuts(created, 'balanced'),
    );
    expect(dome.mesh.infiniteDistance).toBe(true);
    expect(() =>
      dome.update({
        sunDir: [0, 1, 0],
        moonLight: 0,
        clouds: [0.2, 0.1, 0.1, 1],
        cloudOffsetM: [0, 0],
        cameraPos: Vector3.Zero(),
        flash: 0,
      }),
    ).not.toThrow();
  });

  it('dá cor e brilho às estrelas pela cor B−V e pela magnitude', () => {
    expect(starColor(-0.3)[2]).toBe(1);
    expect(starColor(1.6)[0]).toBe(1);
    expect(starColor(1.6)[2]).toBeLessThan(0.5);
    expect(starBrightness(-1.5)).toBe(1);
    expect(starBrightness(6.5)).toBeGreaterThan(0);
    expect(starBrightness(2)).toBeGreaterThan(starBrightness(5));
  });

  it('transpõe a matriz do céu para o vetor linha do Babylon', () => {
    const m = starFrameMatrix([1, 2, 3, 4, 5, 6, 7, 8, 9], Matrix.Identity());
    const out = Vector3.TransformNormal(new Vector3(1, 0, 0), m);
    expect(out.asArray()).toEqual([1, 4, 7]);
  });

  it('cria as estrelas e esconde a malha quando não há estrelas visíveis', () => {
    const stars = createWorldSkyStars(scene(), 900);
    const frame = {
      frameRows: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      cameraPos: Vector3.Zero(),
      timeSec: 0,
    };
    stars.update({ ...frame, visibility: 0 });
    expect(stars.mesh.isVisible).toBe(false);
    stars.update({ ...frame, visibility: 1 });
    expect(stars.mesh.isVisible).toBe(true);
    expect(stars.mesh.getTotalVertices()).toBeGreaterThan(4_000);
  });

  it('põe a lua na direção real e a esconde abaixo do horizonte', () => {
    const moon = createWorldSkyMoon(scene(), 1000);
    const frame = { sunDir: [0, 1, 0] as const, cameraPos: new Vector3(5, 2, 5), veil: 0 };
    moon.update({ ...frame, moonDir: [0, 1, 0] });
    expect(moon.mesh.position.y).toBeCloseTo(1002, 6);
    expect(SKY_MOON.ANGULAR_DIAMETER_DEG).toBeGreaterThan(0.52);
    moon.update({ ...frame, moonDir: [0, -0.5, 0.86] });
    expect(moon.mesh.isVisible).toBe(false);
  });
});
