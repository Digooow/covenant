import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, SkySnapshot, WorldMapLayout } from '@covenant/shared';
import { horizonDipRad } from './world-atmosphere-air.model';
import { type SkyLightDirs, createSkyAtmosphere } from './world-sky-atmosphere';
import { createWorldCloudDecks } from './world-cloud-deck.view';
import { createWorldClouds } from './world-clouds.view';
import { createWorldSkyDome } from './world-sky-dome.view';
import { createWorldSkyEffects } from './world-sky-effects';
import type { SkyLightState } from './world-sky-light.model';
import { createWorldSkyMilkyWay } from './world-sky-milkyway.view';
import { createWorldSkyMoon } from './world-sky-moon.view';
import { createWorldSkyStars } from './world-sky-stars.view';
import { SKY_MOON_GLOW_LOOK, SKY_SUN_LOOK, createSkyGlow } from './world-sky-sun.view';
import type { SkyWeatherTarget } from './world-sky-weather.state';

/**
 * Camadas do céu (MEL-62, refeitas em 26/12): domo, Via Láctea, estrelas, sol no espaço, lua e
 * seu brilho, nuvens e efeitos do clima. Cada camada tem a sua estrutura; aqui elas nascem
 * juntas e recebem, a cada quadro, a mesma astronomia e o mesmo clima.
 */
export const SKY_LAYERS = {
  /** Distâncias em fração do diâmetro do domo: brilho do sol < lua < estrelas < domo. */
  GLOW_RADIUS_SHARE: 0.34,
  MOON_RADIUS_SHARE: 0.44,
  STAR_RADIUS_SHARE: 0.46,
  MOON_SKY_SHARE: 0.015,
  /** Quanto as camadas de nuvem acima da câmera escondem a lua e o disco do sol. */
  MOON_VEIL_SHARE: 0.95,
  SUN_VEIL_SHARE: 0.9,
  /** Camadas de nuvem até a borda da vista (fração do diâmetro do domo). */
  DECK_RADIUS_SHARE: 0.45,
  /** Chuva (mm/h) que deixa a base da camada no cinza mais escuro. */
  STORM_RAIN_MM_H: 8,
  /** De dia o brilho em volta da lua quase some no céu claro. */
  MOON_GLOW_DAY_SHARE: 0.25,
  /** No voo alto o ar acaba e as estrelas aparecem mesmo de dia, como no espaço. */
  SPACE_STARS_FROM_M: 5_000,
  SPACE_STARS_FULL_M: 12_000,
} as const;

export interface SkyLayersOptions {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly tier: HardwareTier;
  readonly domeDiameterM: number;
}

export interface SkyAstroFrame {
  readonly latDeg: number;
  readonly snapshot: SkySnapshot;
  readonly light: SkyLightState;
  readonly frameRows: readonly number[];
}

export function createSkyLayers(options: SkyLayersOptions) {
  const { scene, domeDiameterM: d, tier, layout } = options;
  const atmosphere = createSkyAtmosphere(scene, tier, layout);
  const glow = (name: string, look: typeof SKY_SUN_LOOK) =>
    createSkyGlow(scene, {
      name,
      tier,
      luts: atmosphere.luts,
      radiusM: d * SKY_LAYERS.GLOW_RADIUS_SHARE,
      look,
    });
  return {
    atmosphere,
    dome: createWorldSkyDome(scene, d, tier, atmosphere.luts),
    clouds: createWorldClouds(scene, tier, atmosphere.luts),
    decks: createWorldCloudDecks(scene, tier, d * SKY_LAYERS.DECK_RADIUS_SHARE),
    milkyWay: createWorldSkyMilkyWay(scene, tier, d * SKY_LAYERS.STAR_RADIUS_SHARE),
    stars: createWorldSkyStars(scene, d * SKY_LAYERS.STAR_RADIUS_SHARE, tier),
    sun: glow('world-sky-sun', SKY_SUN_LOOK),
    moonGlow: glow('world-sky-moon-glow', SKY_MOON_GLOW_LOOK),
    moon: createWorldSkyMoon(scene, d * SKY_LAYERS.MOON_RADIUS_SHARE, tier),
    effects: createWorldSkyEffects(scene, tier, layout),
  };
}

export type SkyLayers = ReturnType<typeof createSkyLayers>;
type Vec3Tuple = [number, number, number];

export interface SkyLightRefs {
  sun: DirectionalLight | null;
  hemi: HemisphericLight | null;
}

export function createFrameScratch(lastFrameMs: number) {
  const sunDir: Vec3Tuple = [0, 1, 0];
  const moonDir: Vec3Tuple = [0, 1, 0];
  const northPole: Vec3Tuple = [0, 0, 1];
  const cover = { low: 0, mid: 0, high: 0 };
  const origin = Vector3.Zero();
  const frameRows: readonly number[] = [];
  const glowFrame = { dir: sunDir as readonly [number, number, number], cameraPos: origin };
  return {
    sunDir,
    moonDir,
    northPole,
    cover,
    dirs: { sunDir, moonDir, moonPower: 0 },
    clouds: { eye: origin, nowMs: 0, cover, flash: 0, shade: 0, rain: 0 },
    decks: { eye: origin, nowMs: 0, cover, flash: 0, storm: 0 },
    dome: { sunDir, cameraPos: origin },
    stars: { frameRows, cameraPos: origin, visibility: 0, timeSec: 0, horizonY: 0 },
    sunGlow: { ...glowFrame, veil: 0, strength: 1, timeSec: 0 },
    moonGlow: { ...glowFrame, dir: moonDir, veil: 0, strength: 0, timeSec: 0 },
    moon: { moonDir, sunDir, northPole, cameraPos: origin, illumination: 1, veil: 0 },
    dirScratch: new Vector3(0, -1, 0),
    lastShadowDir: new Vector3(0, -1, 0),
    lights: { sun: null, hemi: null } as SkyLightRefs,
    astro: null as SkyAstroFrame | null,
    lastAstroMs: Number.NEGATIVE_INFINITY,
    lastTintMs: Number.NEGATIVE_INFINITY,
    lastFrameMs,
  };
}

export type SkyFrameScratch = ReturnType<typeof createFrameScratch>;

function moonSkyLight(snapshot: SkySnapshot, light: SkyLightState): number {
  const up = Math.max(0, Math.min(1, snapshot.moon.altitudeDeg / 10));
  return snapshot.moonState.illumination * up * (1 - light.day) * SKY_LAYERS.MOON_SKY_SHARE;
}

export function fillLightDirs(astro: SkyAstroFrame, s: SkyFrameScratch): SkyLightDirs {
  const { sun, moon } = astro.snapshot;
  [s.sunDir[0], s.sunDir[1], s.sunDir[2]] = [sun.x, sun.y, sun.z];
  [s.moonDir[0], s.moonDir[1], s.moonDir[2]] = [moon.x, moon.y, moon.z];
  const rows = astro.frameRows;
  [s.northPole[0], s.northPole[1], s.northPole[2]] = [rows[2] ?? 0, rows[5] ?? 0, rows[8] ?? 1];
  s.dirs.moonPower = moonSkyLight(astro.snapshot, astro.light);
  return s.dirs;
}

/** Estrelas da noite e, no voo alto, também de dia (o céu fica preto sem ar por cima). */
export function starsVisibility(nightVisibility: number, cameraHeightM: number): number {
  const { SPACE_STARS_FROM_M: from, SPACE_STARS_FULL_M: full } = SKY_LAYERS;
  const t = Math.min(1, Math.max(0, (cameraHeightM - from) / (full - from)));
  return Math.max(nightVisibility, t * t * (3 - 2 * t));
}

/** Quanto a chuva e a tempestade escurecem a base das camadas (0 a 1). */
export function stormShare(target: SkyWeatherTarget): number {
  if (target.condition === 'thunderstorm') return 1;
  return Math.min(1, Math.max(0, target.precipitationMmH / SKY_LAYERS.STORM_RAIN_MM_H));
}

function drawLights(
  layers: SkyLayers,
  astro: SkyAstroFrame,
  target: SkyWeatherTarget,
  eye: Vector3,
  nowMs: number,
  s: SkyFrameScratch,
): void {
  const timeSec = nowMs / 1000;
  [s.sunGlow.cameraPos, s.sunGlow.timeSec] = [eye, timeSec];
  const coverAbove = layers.decks.coverAbove();
  s.sunGlow.veil = coverAbove * SKY_LAYERS.SUN_VEIL_SHARE;
  layers.sun.update(s.sunGlow);
  const illumination = astro.snapshot.moonState.illumination;
  const night = 1 - astro.light.day;
  [s.moonGlow.cameraPos, s.moonGlow.timeSec] = [eye, timeSec];
  s.moonGlow.veil = coverAbove * SKY_LAYERS.MOON_VEIL_SHARE;
  s.moonGlow.strength =
    illumination * (SKY_LAYERS.MOON_GLOW_DAY_SHARE + (1 - SKY_LAYERS.MOON_GLOW_DAY_SHARE) * night);
  s.moonGlow.strength *= layers.moon.mesh.isVisible ? 1 : 0;
  layers.moonGlow.update(s.moonGlow);
}

export function drawSky(
  layers: SkyLayers,
  astro: SkyAstroFrame,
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
  [s.decks.eye, s.decks.nowMs, s.decks.flash] = [eye, nowMs, target.flash];
  s.decks.storm = stormShare(target);
  layers.decks.update(s.decks);
  s.clouds.shade = layers.decks.coverAbove();
  s.clouds.rain = s.decks.storm;
  layers.clouds.update(s.clouds);
  const stars = s.stars;
  [stars.frameRows, stars.cameraPos, stars.timeSec] = [astro.frameRows, eye, nowMs / 1000];
  stars.visibility = starsVisibility(astro.light.starVisibility, eye.y);
  stars.horizonY = Math.sin(horizonDipRad(eye.y));
  layers.milkyWay.update(stars);
  layers.stars.update(stars);
  s.moon.cameraPos = eye;
  s.moon.illumination = astro.snapshot.moonState.illumination;
  s.moon.veil = layers.decks.coverAbove() * SKY_LAYERS.MOON_VEIL_SHARE;
  layers.moon.update(s.moon);
  drawLights(layers, astro, target, eye, nowMs, s);
}
