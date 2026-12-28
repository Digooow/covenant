import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  type HardwareTier,
  type SeasonWeights,
  type WorldMapLayout,
  earthCoordinatesAt,
  equatorialToLocalMatrix,
  skySnapshotAt,
} from '@covenant/shared';
import type { SkyLabSource } from '../../../core/engine-ports/world-sky-lab.port';
import { enableAtmosphereFog } from './world-atmosphere-fog.plugin';
import { writeCloudShadowUniform } from './world-cloud-shadow.model';
import { applyWorldHaze } from './world-look.view';
import { dimNatureGlow } from './world-night-glow.model';
import { createSeasonTracker, seasonGroupFor, seasonTint } from './world-season-tint.model';
import { syncCardSeason } from './world-tree-procedural.view';
import { readSkyDebugOverrides, showSkyBackdropProbe } from './world-sky-debug';
import { followSkyLab, skyLabFromDebug } from './world-sky-lab.model';
import {
  type SkyAstroFrame,
  type SkyFrameScratch,
  type SkyLightRefs,
  createFrameScratch,
  createSkyLayers,
  drawSky,
  fillLightDirs,
} from './world-sky-layers';
import { type SkyLightState, skyLightState } from '../vista/vista-light.model';
import { type SkyWeatherTarget, createSkyWeatherState } from './world-sky-weather.state';
import { applyWorldSky } from './world-sky.view';
import type { WorldShadows } from './world-shadows.view';
import { setTerrainCloudShadow } from './world-terrain-splat.material';
import { setWaterIce, setWaterWind } from './world-water.view';
import { waterIceShare } from './world-water-ice.model';
import { startWorldWeatherFeed } from './world-weather.client';
import { setRealWind } from './world-wind.model';

/** Céu real no mundo (MEL-62): liga relógio, astronomia, clima, luz e domo a cada quadro. */
const SKY_CONTROLLER = {
  ASTRO_REFRESH_MS: 1_000,
  TINT_REFRESH_MS: 500,
  SHADOW_TURN_DEG: 0.25,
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
  /** Material do terreno para projetar sombras móveis de nuvens (MEL-71). */
  readonly terrainMaterial?: StandardMaterial;
  readonly clock?: () => number;
  /** Hora e clima de teste do criador; sem ele valem os atalhos da URL. */
  readonly skyLab?: SkyLabSource;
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

interface ShaderLightUniformFlags {
  readonly skyTint: boolean;
  readonly sunDirection: boolean;
  readonly glintColor: boolean;
  readonly keyLight: boolean;
}

const SKY_SCRATCH = new Color3(1, 1, 1);
const GLINT_SCRATCH = new Color3(1, 1, 1);
const KEY_SCRATCH = new Color3(1, 1, 1);
const SHADER_DIR_SCRATCH = new Vector3(0, -1, 0);
const MATERIAL_TINT_CACHE = new WeakMap<ShaderMaterial, Color3>();
const SHADER_UNIFORM_FLAGS = new WeakMap<ShaderMaterial, ShaderLightUniformFlags>();

function uniformFlagsOf(material: ShaderMaterial): ShaderLightUniformFlags {
  const cached = SHADER_UNIFORM_FLAGS.get(material);
  if (cached) return cached;
  const uniforms = material.options.uniforms;
  const flags: ShaderLightUniformFlags = {
    skyTint: uniforms.includes('skyTint'),
    sunDirection: uniforms.includes('sunDirection'),
    glintColor: uniforms.includes('glintColor'),
    keyLight: uniforms.includes('keyLight'),
  };
  SHADER_UNIFORM_FLAGS.set(material, flags);
  return flags;
}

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
  GLINT_SCRATCH.set(light.glintColor[0], light.glintColor[1], light.glintColor[2]);
  const [kr, kg, kb] = light.keyColor;
  KEY_SCRATCH.set(kr * light.keyIntensity, kg * light.keyIntensity, kb * light.keyIntensity);
  SHADER_DIR_SCRATCH.set(light.lightDir[0], light.lightDir[1], light.lightDir[2]).normalize();
  for (const material of scene.materials) {
    if (!(material instanceof ShaderMaterial)) {
      dimNatureGlow(material, SKY_SCRATCH);
      continue;
    }
    const flags = uniformFlagsOf(material);
    if (flags.skyTint) {
      material.setColor3('skyTint', tintFor(material, SKY_SCRATCH, season));
    }
    if (flags.sunDirection) material.setVector3('sunDirection', SHADER_DIR_SCRATCH);
    if (flags.glintColor) material.setColor3('glintColor', GLINT_SCRATCH);
    if (flags.keyLight) material.setColor3('keyLight', KEY_SCRATCH);
    syncCardSeason(material, season);
  }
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

function createSkyRuntime(options: WorldSkyOptions) {
  const { scene, layout } = options;
  const clock = options.clock ?? (() => Date.now());
  const debug = readSkyDebugOverrides(clock());
  const urlSky = skyLabFromDebug(debug);
  const s = createFrameScratch(clock());
  syncLightRefs(scene, s.lights);
  return {
    options,
    layers: createSkyLayers(options),
    feed: startWorldWeatherFeed(layout),
    weather: createSkyWeatherState(),
    lab: followSkyLab(layout, options.skyLab ?? { read: () => urlSky }),
    seasons: createSeasonTracker(),
    clock,
    hideSky: debug.hideSky,
    s,
    cloudShadowScratch: new Vector4(0, 0, 0, 0),
    cloudElapsedSec: 0,
  };
}

function updateTerrainCloudShadow(
  rt: ReturnType<typeof createSkyRuntime>,
  target: SkyWeatherTarget,
  sunAltitudeDeg: number,
  dtSec: number,
): void {
  const mat = rt.options.terrainMaterial;
  if (!mat) return;
  rt.cloudElapsedSec += dtSec;
  const coverage = Math.min(
    1,
    target.cloudLow * 0.85 + target.cloudMid * 0.5 + target.cloudHigh * 0.15,
  );
  const windSpeed = target.wind?.speedMps ?? 0;
  const windX = (target.wind?.dirX ?? 0) * windSpeed;
  const windZ = (target.wind?.dirZ ?? 0) * windSpeed;
  const cs = writeCloudShadowUniform(rt.cloudShadowScratch, {
    windX,
    windZ,
    elapsedSec: rt.cloudElapsedSec,
    coverage,
    sunElevation: Math.sin((sunAltitudeDeg * Math.PI) / 180),
  });
  setTerrainCloudShadow(mat, cs.x, cs.y, cs.z, cs.w);
}

/** O painel mudou algo: troca o clima e refaz sol, luz e cores já neste quadro. */
function applySkyLab(rt: ReturnType<typeof createSkyRuntime>): void {
  if (!rt.lab.changed()) return;
  rt.weather.force(rt.lab.state().weather);
  rt.s.lastAstroMs = rt.s.lastTintMs = Number.NEGATIVE_INFINITY;
}

/** Tom das plantas pela estação, ar no horizonte e gelo na água, no ritmo do tom do céu. */
function refreshTints(
  rt: ReturnType<typeof createSkyRuntime>,
  astro: SkyAstroFrame,
  eye: Vector3,
  skyMs: number,
): void {
  const { options, layers, feed, lab, s } = rt;
  const climate = lab.climate(feed.climate());
  applyShaderLight(options.scene, astro.light, rt.seasons.update(astro.latDeg, skyMs, climate));
  layers.atmosphere.refreshAir(eye, fillLightDirs(astro, s), layers.effects.weather());
  const ice = waterIceShare(climate, feed.current()?.temperatureC ?? null);
  setWaterIce(options.scene, lab.state().frozenWater ? 1 : ice);
}

/**
 * Dois relógios: `nowMs` é o de verdade (quadro, vento das nuvens, chuva, busca do clima) e
 * `skyMs` é o do céu (sol, lua, estrelas e estação), que o painel de teste pode adiantar ou
 * atrasar sem dar um salto nas nuvens nem parar a atualização do clima.
 */
function stepSkyFrame(rt: ReturnType<typeof createSkyRuntime>): void {
  const { options, layers, feed, weather, lab, s } = rt;
  const eye = options.scene.activeCamera?.globalPosition;
  if (!eye) return;
  const nowMs = rt.clock();
  const dtSec = Math.min(SKY_CONTROLLER.MAX_FRAME_SEC, Math.max(0, (nowMs - s.lastFrameMs) / 1000));
  s.lastFrameMs = nowMs;
  applySkyLab(rt);
  const skyMs = nowMs + lab.state().clockOffsetMs;
  feed.tick(eye, nowMs);
  const target = weather.step(feed.current(), dtSec, nowMs);
  setRealWind(options.scene, target.wind);
  setWaterWind(options.scene, target.wind);
  if (nowMs - s.lastAstroMs >= SKY_CONTROLLER.ASTRO_REFRESH_MS) {
    s.lastAstroMs = nowMs;
    s.astro = computeAstro(options.layout, eye, skyMs, target);
    if (applyLights(options.scene, s.astro.light, s)) options.shadows.refresh();
  }
  const astro = s.astro;
  if (!astro) return;
  if (nowMs - s.lastTintMs >= SKY_CONTROLLER.TINT_REFRESH_MS) {
    s.lastTintMs = nowMs;
    refreshTints(rt, astro, eye, skyMs);
  }
  drawSky(layers, astro, target, eye, nowMs, s);
  updateTerrainCloudShadow(rt, target, astro.snapshot.sun.altitudeDeg, dtSec);
  const precipitationShare = Math.max(
    layers.clouds.precipitationShare(eye, nowMs),
    layers.decks.rainAbove(),
  );
  layers.effects.update({
    target,
    alerts: lab.alerts(feed.alerts()),
    light: astro.light,
    eye,
    nowMs,
    dtSec: lab.eventDtSec(dtSec),
    precipitationShare,
  });
  if (rt.hideSky) {
    options.scene.autoClear = true;
    showSkyBackdropProbe(options.scene, layers.dome.mesh);
  }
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
