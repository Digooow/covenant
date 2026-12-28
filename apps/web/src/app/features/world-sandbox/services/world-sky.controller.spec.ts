import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SkyLabState } from '../../../core/engine-ports/world-sky-lab.port';
import { REAL_SKY, skyLabPreset } from './world-sky-lab.model';
import { applyShaderLight, attachWorldSky, prepareWorldBackdrop } from './world-sky.controller';
import { skyLightState } from './world-sky-light.model';
import { PAINTED_TERRAIN_LOOK } from './world-terrain-layers';
import {
  TERRAIN_TEXTURE_SIZES,
  type TerrainSplatPlugin,
  createTerrainSplatMaterial,
} from './world-terrain-splat.material';

function setup(clockIso: string, readLab?: () => SkyLabState) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('sem rede no teste'))),
  );
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 10, Vector3.Zero(), scene);
  const sun = new DirectionalLight('world-sun', new Vector3(0, -1, 0), scene);
  const hemi = new HemisphericLight('world-hemi', new Vector3(0, 1, 0), scene);
  const refresh = vi.fn();
  const time = { nowMs: Date.parse(clockIso) };
  const legacyDome = prepareWorldBackdrop(
    scene,
    { fogStartM: 100, fogEndM: 200, skyDomeDiameterM: 1000 },
    0,
  );
  const sky = attachWorldSky({
    scene,
    layout: getWorldMapLayout(DEFAULT_WORLD_MAP_ID),
    tier: 'balanced',
    domeDiameterM: 1000,
    shadows: {
      cast: vi.fn(),
      remove: vi.fn(),
      castTree: vi.fn(),
      follow: vi.fn(),
      refresh,
      dispose: vi.fn(),
    },
    legacyDome,
    clock: () => time.nowMs,
    skyLab: readLab && { read: readLab },
  });
  const run = (frames: number) => {
    for (let i = 0; i < frames; i += 1) {
      time.nowMs += 250;
      scene.onBeforeRenderObservable.notifyObservers(scene);
    }
  };
  return { engine, scene, sun, hemi, refresh, legacyDome, sky, run };
}

describe('attachWorldSky', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('troca o domo antigo e põe o sol de meio-dia de Joinville a pino', () => {
    const { engine, scene, sun, refresh, legacyDome } = setup('2026-12-21T15:13:00Z');
    expect(legacyDome.isDisposed()).toBe(true);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(sun.direction.y).toBeLessThan(-0.99);
    expect(sun.intensity).toBeGreaterThan(0.5);
    expect(refresh).toHaveBeenCalled();
    expect(scene.getMeshByName('world-sky-real')).not.toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it('escurece a luz à noite', () => {
    const { engine, scene, sun, hemi } = setup('2026-12-22T05:00:00Z');
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(sun.intensity).toBeLessThan(0.5);
    expect(hemi.intensity).toBeLessThan(0.8);
    expect(scene.clearColor.r).toBeLessThan(0.1);
    scene.dispose();
    engine.dispose();
  });

  it('troca hora e clima no quadro seguinte ao do painel e volta ao real', () => {
    let lab: SkyLabState = REAL_SKY;
    const { engine, scene, sun, hemi, run } = setup('2026-12-28T01:11:00Z', () => lab);
    const visible = (name: string) => scene.getMeshByName(name)?.isVisible;
    run(4);
    const night = { sun: sun.intensity, hemi: hemi.intensity };
    expect(night.sun).toBeLessThan(0.5);

    lab = { ...REAL_SKY, clockOffsetMs: 14 * 3_600_000, weather: skyLabPreset('clear') };
    run(1);
    expect(sun.direction.y).toBeLessThan(-0.95);
    run(12);
    expect(sun.intensity).toBeGreaterThan(0.75);
    expect(hemi.intensity).toBeGreaterThan(night.hemi);
    expect(visible('world-rain')).toBe(false);

    for (const [condition, mesh] of [
      ['rain', 'world-rain'],
      ['thunderstorm', 'world-rain'],
      ['snow', 'world-snow'],
    ] as const) {
      lab = { ...lab, weather: skyLabPreset(condition) };
      run(12);
      expect(visible(mesh), condition).toBe(true);
      expect(sun.intensity, condition).toBeLessThan(0.4);
    }

    lab = { ...lab, tornadoAt: { x: 1_500, z: 0 } };
    run(16);
    const funnel = scene.getMeshByName('world-tornado-0');
    expect(funnel?.isVisible).toBe(true);
    expect(funnel?.position.x).toBeCloseTo(1_500, 0);
    expect(funnel?.position.z).toBeCloseTo(0, 0);

    lab = REAL_SKY;
    run(16);
    expect(visible('world-tornado-0')).toBe(false);
    expect(visible('world-snow')).toBe(false);
    expect(sun.intensity).toBeCloseTo(night.sun, 2);
    expect(hemi.intensity).toBeCloseTo(night.hemi, 2);
    scene.dispose();
    engine.dispose();
  });

  it('leva o tint e a direção da luz aos shaders próprios', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new ShaderMaterial('m', scene, 'm', {
      attributes: [],
      uniforms: ['skyTint', 'sunDirection'],
    });
    const setColor = vi.spyOn(material, 'setColor3');
    const night = { altitudeDeg: -40, azimuthDeg: 0, x: 0, y: -0.64, z: 0.77 };
    applyShaderLight(scene, skyLightState(night, night, 0, { cloudLow: 0, cloudMid: 0 }));
    const tint = setColor.mock.calls[0]?.[1] as Color3 | undefined;
    expect(tint?.b).toBeLessThan(0.45);
    expect(tint?.b).toBeGreaterThan(0.2);
    scene.dispose();
    engine.dispose();
  });

  it('pinta a grama pela estação e deixa os outros shaders só com a luz', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const grass = new ShaderMaterial('grama', scene, 'covenantGrass', {
      attributes: [],
      uniforms: ['skyTint'],
    });
    const other = new ShaderMaterial('outro', scene, 'm', {
      attributes: [],
      uniforms: ['skyTint'],
    });
    const grassColor = vi.spyOn(grass, 'setColor3');
    const otherColor = vi.spyOn(other, 'setColor3');
    const noon = { altitudeDeg: 80, azimuthDeg: 0, x: 0, y: 0.98, z: 0.17 };
    const light = skyLightState(noon, noon, 0, { cloudLow: 0, cloudMid: 0 });
    applyShaderLight(scene, light, { spring: 0, summer: 0, autumn: 0, winter: 1 });
    const grassTint = grassColor.mock.calls[0]?.[1] as Color3 | undefined;
    const otherTint = otherColor.mock.calls[0]?.[1] as Color3 | undefined;
    expect(otherTint?.r).toBeCloseTo(light.skyTint[0], 6);
    expect(grassTint?.b).toBeLessThan((otherTint?.b ?? 0) * 0.8);
    scene.dispose();
    engine.dispose();
  });

  it('descarta todas as camadas do céu ao chamar dispose (MEL-75)', () => {
    const { engine, scene, sky } = setup('2026-12-21T15:13:00Z');
    const names = [
      'world-sky-real',
      'world-sky-stars',
      'world-sky-moon',
      'world-rain',
      'world-snow',
      'world-tornado-0',
      'world-clouds',
    ];
    for (const name of names) {
      expect(scene.getMeshByName(name), `${name} deve existir`).not.toBeNull();
    }
    const meshes = names.map((name) => scene.getMeshByName(name));
    sky.dispose();
    sky.dispose();
    for (const mesh of meshes) {
      expect(mesh?.isDisposed(), `${mesh?.name} deve ser descartada`).toBe(true);
    }
    scene.dispose();
    engine.dispose();
  });

  it('atualiza cloudShadow no material do terreno durante o dia com nuvens (MEL-71)', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('sem rede no teste'))),
    );
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 10, Vector3.Zero(), scene);
    const sun = new DirectionalLight('world-sun', new Vector3(0, -1, 0), scene);
    const hemi = new HemisphericLight('world-hemi', new Vector3(0, 1, 0), scene);
    const terrainMaterial = createTerrainSplatMaterial(
      scene,
      TERRAIN_TEXTURE_SIZES.LITE,
      PAINTED_TERRAIN_LOOK,
      (target) => ({ texture: new Texture(null, target), isLoaded: () => true }),
    );
    const sky = attachWorldSky({
      scene,
      layout: getWorldMapLayout(DEFAULT_WORLD_MAP_ID),
      tier: 'balanced',
      domeDiameterM: 1000,
      terrainMaterial,
      shadows: {
        cast: vi.fn(),
        remove: vi.fn(),
        castTree: vi.fn(),
        follow: vi.fn(),
        refresh: vi.fn(),
        dispose: vi.fn(),
      },
      clock: () => Date.parse('2026-12-21T15:13:00Z'),
    });
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(sun.intensity).toBeGreaterThan(0.5);
    expect(hemi.intensity).toBeGreaterThan(0);
    const plugin = terrainMaterial.pluginManager?.getPlugin<TerrainSplatPlugin>('TerrainSplat');
    expect(plugin?.cloudShadow.z).toBeGreaterThan(0);
    expect(plugin?.cloudShadow.w).toBeGreaterThan(0);
    sky.dispose();
    scene.dispose();
    engine.dispose();
  });
});
