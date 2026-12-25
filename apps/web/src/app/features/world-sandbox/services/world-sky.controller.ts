import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  type HardwareTier,
  type SeasonWeights,
  type SkySnapshot,
  type WorldMapLayout,
  earthCoordinatesAt,
  equatorialToLocalMatrix,
  skySnapshotAt,
} from '@covenant/shared';
import { enableAtmosphereFog } from './world-atmosphere-fog.plugin';
import { applyWorldHaze } from './world-look.view';
import { dimNatureGlow } from './world-night-glow.model';
import { createSeasonTracker, seasonGroupFor, seasonTint } from './world-season-tint.model';
import { syncCardSeason } from './world-tree-procedural.view';
import { type SkyLightDirs, createSkyAtmosphere } from './world-sky-atmosphere';
import { createWorldClouds } from './world-clouds.view';
import { createWorldSkyDome } from './world-sky-dome.view';
import { createWorldSkyEffects } from './world-sky-effects';
import { readSkyDebugOverrides } from './world-sky-debug';
import { type SkyLightState, skyLightState } from './world-sky-light.model';
import { createWorldSkyMoon } from './world-sky-moon.view';
import { createWorldSkyStars } from './world-sky-stars.view';
import { type SkyWeatherTarget, createSkyWeatherState } from './world-sky-weather.state';
import { applyWorldSky } from './world-sky.view';
import type { WorldShadows } from './world-shadows.view';
import { setWaterIce, setWaterWind } from './world-water.view';
import { waterIceShare } from './world-water-ice.model';
import { startWorldWeatherFeed } from './world-weather.client';
import { setRealWind } from './world-wind.model';

/** Céu real no mundo (MEL-62): liga relógio, astronomia, clima, luz e domo a cada quadro. */
const SKY_CONTROLLER = {
  ASTRO_REFRESH_MS: 1_000,
  TINT_REFRESH_MS: 500,
  SHADOW_TURN_DEG: 0.25,
  STAR_RADIUS_SHARE: 0.46,
  MOON_RADIUS_SHARE: 0.44,
  MOON_SKY_SHARE: 0.015,
  MOON_VEIL_SHARE: 0.9,
  MAX_FRAME_SEC: 0.25,
  HORIZON_CLEAR: [0.7, 0.78, 0.86],
} as const;

export interface WorldSkyOptions {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly tier: HardwareTier;
  readonly domeDiameterM: number;
  readonly shadows: WorldShadows;
  /** Domo antigo de cores fixas, descartado quando o céu real monta. */
  readonly legacyDome?: Mesh;
  readonly clock?: () => number;
}

export interface WorldSkyController {
  readonly dispose: () => void;
}

interface SkyBackdropRange {
  readonly fogStartM: number;
  readonly fogEndM: number;
  readonly skyDomeDiameterM: number;
}

/** Cor de fundo e neblina antes do céu real montar; devolve o domo antigo para descarte. */
export function prepareWorldBackdrop(
  scene: Scene,
  range: SkyBackdropRange,
  hazeDensity: number,
): Mesh {
  const dome = applyWorldSky(scene, {
    fogStartM: range.fogStartM,
    fogEndM: range.fogEndM,
    domeDiameterM: range.skyDomeDiameterM,
  });
  applyWorldHaze(scene, hazeDensity);
  enableAtmosphereFog(scene);
  return dome;
}

const COS_SHADOW_TURN = Math.cos((SKY_CONTROLLER.SHADOW_TURN_DEG * Math.PI) / 180);

function applyLights(scene: Scene, light: SkyLightState, lastDir: Vector3): boolean {
  const sun = scene.getLightByName('world-sun') as DirectionalLight | null;
  const hemi = scene.getLightByName('world-hemi') as HemisphericLight | null;
  const dir = new Vector3(...light.lightDir).normalize();
  if (sun) {
    sun.direction.copyFrom(dir);
    sun.intensity = light.keyIntensity;
    sun.diffuse.set(...light.keyColor);
  }
  if (hemi) {
    hemi.intensity = light.fillIntensity;
    hemi.diffuse.set(...light.fillColor);
    hemi.groundColor.set(...light.groundColor);
  }
  const [r, g, b] = SKY_CONTROLLER.HORIZON_CLEAR;
  scene.clearColor = new Color4(r * light.day, g * light.day, b * light.day, 1);
  const turned = Vector3.Dot(dir, lastDir) < COS_SHADOW_TURN;
  if (turned) lastDir.copyFrom(dir);
  return turned;
}

function tintFor(material: ShaderMaterial, sky: Color3, season?: SeasonWeights): Color3 {
  const group = season ? seasonGroupFor(material.shaderPath, material.name) : null;
  if (!group || !season) return sky;
  const [r, g, b] = seasonTint(group, season);
  return new Color3(sky.r * r, sky.g * g, sky.b * b);
}

/**
 * Leva o `skyTint` e a direção da luz aos shaders próprios (grama, copas, horizonte). Com a
 * estação, o tom de cada grupo de planta multiplica a luz do céu.
 */
export function applyShaderLight(scene: Scene, light: SkyLightState, season?: SeasonWeights): void {
  const sky = new Color3(...light.skyTint);
  const dir = new Vector3(...light.lightDir).normalize();
  for (const material of scene.materials) {
    if (!(material instanceof ShaderMaterial)) {
      dimNatureGlow(material, sky);
      continue;
    }
    const uniforms = material.options.uniforms;
    if (uniforms.includes('skyTint')) material.setColor3('skyTint', tintFor(material, sky, season));
    if (uniforms.includes('sunDirection')) material.setVector3('sunDirection', dir);
    syncCardSeason(material, season);
  }
}

function moonSkyLight(snapshot: SkySnapshot, light: SkyLightState): number {
  const up = Math.max(0, Math.min(1, snapshot.moon.altitudeDeg / 10));
  return snapshot.moonState.illumination * up * (1 - light.day) * SKY_CONTROLLER.MOON_SKY_SHARE;
}

interface SkyAstro {
  readonly latDeg: number;
  readonly snapshot: SkySnapshot;
  readonly light: SkyLightState;
  readonly frameRows: readonly number[];
}

function computeAstro(
  layout: WorldMapLayout,
  eye: Vector3,
  nowMs: number,
  target: SkyWeatherTarget,
): SkyAstro {
  const earth = earthCoordinatesAt(layout, { x: eye.x, z: eye.z });
  const snapshot = skySnapshotAt(nowMs, earth);
  return {
    latDeg: earth.latDeg,
    snapshot,
    light: skyLightState(snapshot.sun, snapshot.moon, snapshot.moonState.illumination, target),
    frameRows: equatorialToLocalMatrix(earth.latDeg, snapshot.localSiderealDeg),
  };
}

function createSkyLayers(options: WorldSkyOptions) {
  const { scene, domeDiameterM } = options;
  const atmosphere = createSkyAtmosphere(scene, options.tier);
  return {
    atmosphere,
    dome: createWorldSkyDome(scene, domeDiameterM, options.tier, atmosphere.luts),
    clouds: createWorldClouds(scene, options.tier, atmosphere.luts),
    stars: createWorldSkyStars(scene, domeDiameterM * SKY_CONTROLLER.STAR_RADIUS_SHARE),
    moon: createWorldSkyMoon(scene, domeDiameterM * SKY_CONTROLLER.MOON_RADIUS_SHARE),
    effects: createWorldSkyEffects(scene, options.tier, options.layout),
  };
}

type SkyLayers = ReturnType<typeof createSkyLayers>;

interface SkyDrawFrame {
  readonly eye: Vector3;
  readonly nowMs: number;
}

function lightDirs(astro: SkyAstro): SkyLightDirs {
  const { snapshot, light } = astro;
  return {
    sunDir: [snapshot.sun.x, snapshot.sun.y, snapshot.sun.z],
    moonDir: [snapshot.moon.x, snapshot.moon.y, snapshot.moon.z],
    moonPower: moonSkyLight(snapshot, light),
  };
}

function drawSky(
  layers: SkyLayers,
  astro: SkyAstro,
  target: SkyWeatherTarget,
  frame: SkyDrawFrame,
): void {
  const { light } = astro;
  const dirs = lightDirs(astro);
  const { sunDir, moonDir } = dirs;
  layers.atmosphere.follow(frame.eye, dirs);
  layers.dome.update({ sunDir, cameraPos: frame.eye });
  layers.clouds.update({
    eye: frame.eye,
    nowMs: frame.nowMs,
    cover: { low: target.cloudLow, mid: target.cloudMid, high: target.cloudHigh },
    flash: target.flash,
  });
  layers.stars.update({
    frameRows: astro.frameRows,
    cameraPos: frame.eye,
    visibility: light.starVisibility,
    timeSec: frame.nowMs / 1000,
  });
  layers.moon.update({
    moonDir,
    sunDir,
    cameraPos: frame.eye,
    veil: target.cloudLow * SKY_CONTROLLER.MOON_VEIL_SHARE,
  });
}

function disposeSkyLayers(layers: SkyLayers): void {
  layers.effects.dispose();
  layers.moon.dispose();
  layers.stars.dispose();
  layers.clouds.dispose();
  layers.dome.dispose();
  layers.atmosphere.dispose();
}

export function attachWorldSky(options: WorldSkyOptions): WorldSkyController {
  const { scene, layout } = options;
  const clock = options.clock ?? (() => Date.now());
  const debug = readSkyDebugOverrides(clock());
  const now = (): number => clock() + debug.clockOffsetMs;
  const layers = createSkyLayers(options);
  options.legacyDome?.dispose();
  const feed = startWorldWeatherFeed(layout);
  const weather = createSkyWeatherState(debug.condition);
  const seasons = createSeasonTracker();
  const lastShadowDir = new Vector3(0, -1, 0);
  let astro: SkyAstro | null = null;
  let lastAstroMs = Number.NEGATIVE_INFINITY;
  let lastTintMs = Number.NEGATIVE_INFINITY;
  let lastFrameMs = now();

  const observer = scene.onBeforeRenderObservable.add(() => {
    const eye = scene.activeCamera?.globalPosition;
    if (!eye) return;
    const nowMs = now();
    const dtSec = Math.min(SKY_CONTROLLER.MAX_FRAME_SEC, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    feed.tick(eye, nowMs);
    const target = weather.step(feed.current(), dtSec, nowMs);
    setRealWind(scene, target.wind);
    setWaterWind(scene, target.wind);
    if (nowMs - lastAstroMs >= SKY_CONTROLLER.ASTRO_REFRESH_MS) {
      lastAstroMs = nowMs;
      astro = computeAstro(layout, eye, nowMs, target);
      if (applyLights(scene, astro.light, lastShadowDir)) options.shadows.refresh();
    }
    if (!astro) return;
    if (nowMs - lastTintMs >= SKY_CONTROLLER.TINT_REFRESH_MS) {
      lastTintMs = nowMs;
      applyShaderLight(scene, astro.light, seasons.update(astro.latDeg, nowMs, feed.climate()));
      layers.atmosphere.refreshAir(eye, lightDirs(astro), layers.effects.weather());
      setWaterIce(scene, waterIceShare(feed.climate(), feed.current()?.temperatureC ?? null));
    }
    drawSky(layers, astro, target, { eye, nowMs });
    layers.effects.update({
      target,
      alerts: feed.alerts(),
      light: astro.light,
      eye,
      nowMs,
      dtSec,
      precipitationShare: layers.clouds.precipitationShare(eye, nowMs),
    });
  });

  let disposed = false;
  let disposeObserver: ReturnType<typeof scene.onDisposeObservable.addOnce> = null;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    scene.onBeforeRenderObservable.remove(observer);
    scene.onDisposeObservable.remove(disposeObserver);
    feed.dispose();
    disposeSkyLayers(layers);
    setRealWind(scene, null);
  };
  disposeObserver = scene.onDisposeObservable.addOnce(dispose);
  return { dispose };
}
