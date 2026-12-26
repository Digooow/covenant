import { Constants } from '@babylonjs/core/Engines/constants';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import { createWorldClouds } from './world-clouds.view';
import { createWorldSkyDome } from './world-sky-dome.view';
import { starsVisibility } from './world-sky-layers';
import { SKY_MILKY_WAY, createWorldSkyMilkyWay } from './world-sky-milkyway.view';
import { SKY_MOON, createWorldSkyMoon, moonAboveHorizon } from './world-sky-moon.view';
import { SKY_MOON_GLOW_LOOK, SKY_SUN_LOOK, createSkyGlow } from './world-sky-sun.view';
import {
  SKY_STARS,
  createWorldSkyStars,
  skyStarsFor,
  starVertexData,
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

  it('cria o domo e passa o quadro aos uniforms', () => {
    const created = scene();
    const dome = createWorldSkyDome(
      created,
      1000,
      'balanced',
      createAtmosphereLuts(created, 'balanced'),
    );
    expect(dome.mesh.infiniteDistance).toBe(true);
    expect(() => dome.update({ sunDir: [0, 1, 0], cameraPos: Vector3.Zero() })).not.toThrow();
    expect(dome.mesh.material?.getClassName()).toBe('ShaderMaterial');
    dome.dispose();
    expect(dome.mesh.isDisposed()).toBe(true);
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
    const stars = createWorldSkyStars(scene(), 900, 'lite');
    const frame = {
      frameRows: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      cameraPos: Vector3.Zero(),
      timeSec: 0,
      horizonY: 0,
    };
    stars.update({ ...frame, visibility: 0 });
    expect(stars.mesh.isVisible).toBe(false);
    stars.update({ ...frame, visibility: 1 });
    expect(stars.mesh.isVisible).toBe(true);
    expect(stars.mesh.getTotalVertices()).toBeGreaterThan(4 * SKY_STARS.MILKY_WAY_COUNT.lite);
    expect(stars.mesh.alphaIndex).toBe(SKY_STARS.ORDER);
  });

  it('enche o céu com as estrelas fracas da Via Láctea, mais no Ultra', () => {
    expect(skyStarsFor('ultra').length).toBeGreaterThan(skyStarsFor('lite').length);
    expect(skyStarsFor('lite').length).toBeGreaterThan(SKY_STARS.MILKY_WAY_COUNT.lite);
    expect(starBrightness(9)).toBeGreaterThan(0);
  });

  it('mostra estrelas de dia só no voo alto, onde o ar acaba', () => {
    expect(starsVisibility(0, 2)).toBe(0);
    expect(starsVisibility(0, 12_000)).toBe(1);
    expect(starsVisibility(0.4, 2)).toBeCloseTo(0.4, 6);
    expect(starsVisibility(0, 8_000)).toBeGreaterThan(0);
  });

  it('cria a Via Láctea por perfil e a esconde sem estrelas', () => {
    const milky = createWorldSkyMilkyWay(scene(), 'balanced', 900);
    const frame = {
      frameRows: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      cameraPos: Vector3.Zero(),
      horizonY: 0,
    };
    milky.update({ ...frame, visibility: 0 });
    expect(milky.mesh.isVisible).toBe(false);
    milky.update({ ...frame, visibility: 1 });
    expect(milky.mesh.isVisible).toBe(true);
    expect(milky.mesh.alphaIndex).toBe(SKY_MILKY_WAY.ORDER);
    milky.dispose();
    expect(milky.mesh.isDisposed()).toBe(true);
  });

  it('desenha o sol gigante e o brilho da lua num quadro que some sem força', () => {
    const created = scene();
    const luts = createAtmosphereLuts(created, 'lite');
    const sun = createSkyGlow(created, {
      name: 'sol',
      tier: 'lite',
      luts,
      radiusM: 300,
      look: SKY_SUN_LOOK,
    });
    const frame = { dir: [0, 1, 0] as const, cameraPos: Vector3.Zero(), veil: 0, timeSec: 0 };
    sun.update({ ...frame, strength: 1 });
    expect(sun.mesh.isVisible).toBe(true);
    expect(sun.mesh.getTotalVertices()).toBe(4);
    expect(SKY_SUN_LOOK.discRadiusDeg * 2).toBeGreaterThan(0.53 * 6);
    sun.update({ ...frame, strength: 0 });
    expect(sun.mesh.isVisible).toBe(false);
    expect(SKY_MOON_GLOW_LOOK.discPower).toBe(0);
    expect(SKY_MOON_GLOW_LOOK.discRadiusDeg).toBeCloseTo(SKY_MOON.ANGULAR_DIAMETER_DEG / 2, 6);
    sun.dispose();
    expect(sun.mesh.isDisposed()).toBe(true);
  });

  it('desenha cada estrela como quadradinho de triângulos, sem ponto (o WebGPU só tem ponto de 1 px)', () => {
    const stars = createWorldSkyStars(scene(), 900, 'lite');
    expect(stars.mesh.material?.fillMode).toBe(Constants.MATERIAL_TriangleFillMode);
    const data = starVertexData([
      { raDeg: 0, decDeg: 0, magnitude: 1, colorIndex: 0.6 },
      { raDeg: 40, decDeg: 20, magnitude: 4, colorIndex: 0 },
    ]);
    expect(data.positions).toHaveLength(2 * 4 * 3);
    expect(data.uvs).toEqual([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]);
    expect(data.indices).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  });

  it('põe a lua na direção real e a esconde abaixo do horizonte', () => {
    const moon = createWorldSkyMoon(scene(), 1000, 'lite');
    const frame = {
      sunDir: [0, 1, 0] as const,
      northPole: [0, 0.5, 0.86] as const,
      cameraPos: new Vector3(5, 2, 5),
      illumination: 1,
      veil: 0,
    };
    moon.update({ ...frame, moonDir: [0, 1, 0] });
    expect(moon.mesh.position.y).toBeCloseTo(1002, 6);
    expect(SKY_MOON.ANGULAR_DIAMETER_DEG).toBeGreaterThan(0.52);
    moon.update({ ...frame, moonDir: [0, -0.5, 0.86] });
    expect(moon.mesh.isVisible).toBe(false);
    expect(moon.mesh.alphaIndex).toBe(SKY_MOON.ORDER);
  });

  it('esconde a lua só quando ela desce atrás da curva do planeta vista daquela altura', () => {
    expect(moonAboveHorizon(-0.1, 2)).toBe(false);
    expect(moonAboveHorizon(-0.1, 11_885)).toBe(true);
    expect(moonAboveHorizon(-0.7, 11_885)).toBe(false);
  });

  it('evita reenviar buffers de nuvens idênticas para a GPU (MEL-76)', () => {
    const created = scene();
    const clouds = createWorldClouds(
      created,
      'balanced',
      createAtmosphereLuts(created, 'balanced'),
    );
    const setBuffer = vi.spyOn(clouds.mesh, 'thinInstanceSetBuffer');
    const eye = new Vector3(0, 30, 0);
    const cover = { low: 0.9, mid: 0.6, high: 0.5 };
    const t0 = 1_800_000_000_000;
    clouds.update({ eye, nowMs: t0, cover, flash: 0 });
    expect(setBuffer).toHaveBeenCalledTimes(2);
    setBuffer.mockClear();
    clouds.update({ eye, nowMs: t0 + 500, cover, flash: 0.4 });
    expect(setBuffer).not.toHaveBeenCalled();
    const clear = { low: 0, mid: 0, high: 0 };
    clouds.update({ eye, nowMs: t0 + 1_100, cover: clear, flash: 0 });
    expect(setBuffer).not.toHaveBeenCalled();
    expect(clouds.mesh.thinInstanceCount).toBe(0);
    clouds.update({ eye, nowMs: t0 + 2_200, cover: clear, flash: 0 });
    expect(setBuffer).not.toHaveBeenCalled();
    clouds.update({ eye, nowMs: t0 + 2_300, cover, flash: 0 });
    expect(setBuffer).toHaveBeenCalledTimes(2);
    clouds.dispose();
  });
});
