import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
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
import { readSkyDebugOverrides, showSkyBackdropProbe } from './world-sky-debug';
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

/** Cor de fundo e neblina antes do céu real montar; devolve o domo antigo para descarte. */
export function prepareWorldBackdrop(
  scene: Scene,
  range: Readonly<Record<'fogStartM' | 'fogEndM' | 'skyDomeDiameterM', number>>,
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

interface SkyLightRefs {
  sun: DirectionalLight | null;
  hemi: HemisphericLight | null;
}

const SKY_SCRATCH = new Color3(1, 1, 1);
const SHADER_DIR_SCRATCH = new Vector3(0, -1, 0);
const MATERIAL_TINT_CACHE = new WeakMap<ShaderMaterial, Color3>();

function syncLightRefs(scene: Scene, refs: SkyLightRefs): void {
  const sunDead = !refs.sun || refs.sun.isDisposed();
  const hemiDead = !refs.hemi || refs.hemi.isDisposed();
  if (sunDead) refs.sun = scene.getLightByName('world-sun') as DirectionalLight | null;
  if (hemiDead) refs.hemi = scene.getLightByName('world-hemi') as HemisphericLight | null;
}

function applyLights(scene: Scene, light: SkyLightState, s: SkyFrameScratch): boolean {
  syncLightRefs(scene, s.lights);
  const { sun, hemi } = s.lights;
  const dir = s.dirScratch.set(light.lightDir[0], light.lightDir[1], light.lightDir[2]).normalize();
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
  scene.clearColor.set(r * light.day, g * light.day, b * light.day, 1);
  const turned = Vector3.Dot(dir, s.lastShadowDir) < COS_SHADOW_TURN;
  if (turned) s.lastShadowDir.copyFrom(dir);
  return turned;
}

function tintFor(material: ShaderMaterial, sky: Color3, season?: SeasonWeights): Color3 {
  const group = season ? seasonGroupFor(material.shaderPath, material.name) : null;
  if (!group || !season) return sky;
  const [r, g, b] = seasonTint(group, season);
  const out = MATERIAL_TINT_CACHE.get(material) ?? new Color3(1, 1, 1);
  MATERIAL_TINT_CACHE.set(material, out);
  return out.set(sky.r * r, sky.g * g, sky.b * b);
}

/**
 * Leva o `skyTint` e a direção da luz aos shaders próprios (grama, copas, horizonte). Com a
 * estação, o tom de cada grupo de planta multiplica a luz do céu.
 */
export function applyShaderLight(scene: Scene, light: SkyLightState, season?: SeasonWeights): void {
  SKY_SCRATCH.set(light.skyTint[0], light.skyTint[1], light.skyTint[2]);
  SHADER_DIR_SCRATCH.set(light.lightDir[0], light.lightDir[1], light.lightDir[2]).normalize();
  for (const material of scene.materials) {
    if (!(material instanceof ShaderMaterial)) {
      dimNatureGlow(material, SKY_SCRATCH);
      continue;
    }
    const u = material.options.uniforms;
    if (u.includes('skyTint')) {
      material.setColor3('skyTint', tintFor(material, SKY_SCRATCH, season));
    }
    if (u.includes('sunDirection')) material.setVector3('sunDirection', SHADER_DIR_SCRATCH);
    syncCardSeason(material, season);
  }
}

function moonSkyLight(snapshot: SkySnapshot, light: SkyLightState): number {
  const up = Math.max(0, Math.min(1, snapshot.moon.altitudeDeg / 10));
  return snapshot.moonState.illumination * up * (1 - light.day) * SKY_CONTROLLER.MOON_SKY_SHARE;
}

function computeAstro(
  layout: WorldMapLayout,
  eye: Vector3,
  nowMs: number,
  target: SkyWeatherTarget,
) {
  const earth = earthCoordinatesAt(layout, { x: eye.x, z: eye.z });
  const snapshot = skySnapshotAt(nowMs, earth);
  return {
    latDeg: earth.latDeg,
    snapshot,
    light: skyLightState(snapshot.sun, snapshot.moon, snapshot.moonState.illumination, target),
    frameRows: equatorialToLocalMatrix(earth.latDeg, snapshot.localSiderealDeg),
  };
}

type SkyAstro = ReturnType<typeof computeAstro>;

function createSkyLayers(options: WorldSkyOptions) {
  const { scene, domeDiameterM, tier, layout } = options;
  const atmosphere = createSkyAtmosphere(scene, tier);
  return {
    atmosphere,
    dome: createWorldSkyDome(scene, domeDiameterM, tier, atmosphere.luts),
    clouds: createWorldClouds(scene, tier, atmosphere.luts),
    stars: createWorldSkyStars(scene, domeDiameterM * SKY_CONTROLLER.STAR_RADIUS_SHARE),
    moon: createWorldSkyMoon(scene, domeDiameterM * SKY_CONTROLLER.MOON_RADIUS_SHARE),
    effects: createWorldSkyEffects(scene, tier, layout),
  };
}

type SkyLayers = ReturnType<typeof createSkyLayers>;
type Vec3Tuple = [number, number, number];

function createFrameScratch(lastFrameMs: number) {
  const sunDir: Vec3Tuple = [0, 1, 0];
  const moonDir: Vec3Tuple = [0, 1, 0];
  const cover = { low: 0, mid: 0, high: 0 };
  const origin = Vector3.Zero();
  const frameRows: readonly number[] = [];
  return {
    sunDir,
    moonDir,
    cover,
    dirs: { sunDir, moonDir, moonPower: 0 },
    clouds: { eye: origin, nowMs: 0, cover, flash: 0 },
    dome: { sunDir, cameraPos: origin },
    stars: { frameRows, cameraPos: origin, visibility: 0, timeSec: 0 },
    moon: { moonDir, sunDir, cameraPos: origin, veil: 0 },
    dirScratch: new Vector3(0, -1, 0),
    lastShadowDir: new Vector3(0, -1, 0),
    lights: { sun: null, hemi: null } as SkyLightRefs,
    astro: null as SkyAstro | null,
    lastAstroMs: Number.NEGATIVE_INFINITY,
    lastTintMs: Number.NEGATIVE_INFINITY,
    lastFrameMs,
  };
}

type SkyFrameScratch = ReturnType<typeof createFrameScratch>;

function fillLightDirs(astro: SkyAstro, s: SkyFrameScratch): SkyLightDirs {
  const { sun, moon } = astro.snapshot;
  s.sunDir[0] = sun.x;
  s.sunDir[1] = sun.y;
  s.sunDir[2] = sun.z;
  s.moonDir[0] = moon.x;
  s.moonDir[1] = moon.y;
  s.moonDir[2] = moon.z;
  s.dirs.moonPower = moonSkyLight(astro.snapshot, astro.light);
  return s.dirs;
}

function drawSky(
  layers: SkyLayers,
  astro: SkyAstro,
  target: SkyWeatherTarget,
  eye: Vector3,
  nowMs: number,
  s: SkyFrameScratch,
): void {
  layers.atmosphere.follow(eye, fillLightDirs(astro, s));
  s.dome.cameraPos = eye;
  layers.dome.update(s.dome);
  [s.cover.low, s.cover.mid, s.cover.high] = [target.cloudLow, target.cloudMid, target.cloudHigh];
  [s.clouds.eye, s.clouds.nowMs, s.clouds.flash] = [eye, nowMs, target.flash];
  layers.clouds.update(s.clouds);
  s.stars.frameRows = astro.frameRows;
  s.stars.cameraPos = eye;
  s.stars.visibility = astro.light.starVisibility;
  s.stars.timeSec = nowMs / 1000;
  layers.stars.update(s.stars);
  s.moon.cameraPos = eye;
  s.moon.veil = target.cloudLow * SKY_CONTROLLER.MOON_VEIL_SHARE;
  layers.moon.update(s.moon);
}

function createSkyRuntime(options: WorldSkyOptions) {
  const { scene, layout } = options;
  const clock = options.clock ?? (() => Date.now());
  const debug = readSkyDebugOverrides(clock());
  const now = (): number => clock() + debug.clockOffsetMs;
  const s = createFrameScratch(now());
  syncLightRefs(scene, s.lights);
  return {
    options,
    layers: createSkyLayers(options),
    feed: startWorldWeatherFeed(layout),
    weather: createSkyWeatherState(debug.condition),
    seasons: createSeasonTracker(),
    now,
    hideSky: debug.hideSky,
    s,
  };
}

function stepSkyFrame(rt: ReturnType<typeof createSkyRuntime>): void {
  const { options, layers, feed, weather, seasons, now, s } = rt;
  const eye = options.scene.activeCamera?.globalPosition;
  if (!eye) return;
  const nowMs = now();
  const dtSec = Math.min(SKY_CONTROLLER.MAX_FRAME_SEC, Math.max(0, (nowMs - s.lastFrameMs) / 1000));
  s.lastFrameMs = nowMs;
  feed.tick(eye, nowMs);
  const target = weather.step(feed.current(), dtSec, nowMs);
  setRealWind(options.scene, target.wind);
  setWaterWind(options.scene, target.wind);
  if (nowMs - s.lastAstroMs >= SKY_CONTROLLER.ASTRO_REFRESH_MS) {
    s.lastAstroMs = nowMs;
    s.astro = computeAstro(options.layout, eye, nowMs, target);
    if (applyLights(options.scene, s.astro.light, s)) options.shadows.refresh();
  }
  const astro = s.astro;
  if (!astro) return;
  if (nowMs - s.lastTintMs >= SKY_CONTROLLER.TINT_REFRESH_MS) {
    s.lastTintMs = nowMs;
    const season = seasons.update(astro.latDeg, nowMs, feed.climate());
    applyShaderLight(options.scene, astro.light, season);
    layers.atmosphere.refreshAir(eye, fillLightDirs(astro, s), layers.effects.weather());
    setWaterIce(options.scene, waterIceShare(feed.climate(), feed.current()?.temperatureC ?? null));
  }
  drawSky(layers, astro, target, eye, nowMs, s);
  const precipitationShare = layers.clouds.precipitationShare(eye, nowMs);
  layers.effects.update({
    target,
    alerts: feed.alerts(),
    light: astro.light,
    eye,
    nowMs,
    dtSec,
    precipitationShare,
  });
  if (rt.hideSky) showSkyBackdropProbe(options.scene, layers.dome.mesh);
}

export function attachWorldSky(options: WorldSkyOptions): WorldSkyController {
  const rt = createSkyRuntime(options);
  options.legacyDome?.dispose();
  const observer = options.scene.onBeforeRenderObservable.add(() => stepSkyFrame(rt));
  let disposed = false;
  let disposeObs: ReturnType<typeof options.scene.onDisposeObservable.addOnce> = null;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    options.scene.onBeforeRenderObservable.remove(observer);
    options.scene.onDisposeObservable.remove(disposeObs);
    rt.feed.dispose();
    for (const layer of Object.values(rt.layers).reverse()) layer.dispose();
    setRealWind(options.scene, null);
  };
  disposeObs = options.scene.onDisposeObservable.addOnce(dispose);
  return { dispose };
}
