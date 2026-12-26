import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import grassShaders from './world-grass-shaders.data.json';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_WIND,
  type WorldVector3,
  type WorldWindState,
  getWorldMapLayout,
  windBaseAt,
  windResponse,
} from '@covenant/shared';

/** Vento (MEL-57) e dobra pela passagem (MEL-58) da grama: docs/design-de-jogo/vento.md. */
export const GRASS_WIND = {
  ACTOR_SLOTS: 8,
  ACTOR_RADIUS_M: 0.7,
  MAX_TIP_BEND_M: 0.21,
  GUST_CELLS: 64,
} as const;

export const GRASS_WIND_GLSL = grassShaders.grassWind
  .join('\n')
  .replaceAll('__ACTOR_SLOTS__', String(GRASS_WIND.ACTOR_SLOTS))
  .replaceAll('__GUST_CELLS__', String(GRASS_WIND.GUST_CELLS));

export interface SceneFogCache {
  r: number;
  g: number;
  b: number;
  density: number;
}

export function createSceneFogCache(): SceneFogCache {
  return { r: Number.NaN, g: Number.NaN, b: Number.NaN, density: Number.NaN };
}

export interface CameraUniformCache {
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  focusX: number;
  focusY: number;
  focusZ: number;
  curveX: number;
  curveZ: number;
}

export function createCameraUniformCache(): CameraUniformCache {
  return {
    eyeX: Number.NaN,
    eyeY: Number.NaN,
    eyeZ: Number.NaN,
    focusX: Number.NaN,
    focusY: Number.NaN,
    focusZ: Number.NaN,
    curveX: Number.NaN,
    curveZ: Number.NaN,
  };
}

function sameVec3(x: number, y: number, z: number, point: WorldVector3): boolean {
  return x === point.x && y === point.y && z === point.z;
}

export function diffCameraUniforms(
  cache: CameraUniformCache,
  eye: WorldVector3 | null | undefined,
  focus: WorldVector3 | null | undefined,
): {
  readonly eyeChanged: boolean;
  readonly focusChanged: boolean;
  readonly curveChanged: boolean;
} {
  let eyeChanged = false;
  let curveChanged = false;
  if (eye) {
    eyeChanged = !sameVec3(cache.eyeX, cache.eyeY, cache.eyeZ, eye);
    curveChanged = cache.curveX !== eye.x || cache.curveZ !== eye.z;
    if (eyeChanged) {
      cache.eyeX = eye.x;
      cache.eyeY = eye.y;
      cache.eyeZ = eye.z;
    }
    if (curveChanged) {
      cache.curveX = eye.x;
      cache.curveZ = eye.z;
    }
  }
  const focusChanged = Boolean(focus && !sameVec3(cache.focusX, cache.focusY, cache.focusZ, focus));
  if (focus && focusChanged) {
    cache.focusX = focus.x;
    cache.focusY = focus.y;
    cache.focusZ = focus.z;
  }
  return { eyeChanged, focusChanged, curveChanged };
}

export function checkSceneFogChanged(scene: Scene, cache: SceneFogCache): number | null {
  const density = scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0;
  const fc = scene.fogColor;
  if (cache.r === fc.r && cache.g === fc.g && cache.b === fc.b && cache.density === density) {
    return null;
  }
  cache.r = fc.r;
  cache.g = fc.g;
  cache.b = fc.b;
  cache.density = density;
  return density;
}

interface GrassWindScene {
  readonly actors: number[];
  readonly gust: Vector4;
  readonly bend: Vector2;
  lastSec: number;
  /** Vento real da região (MEL-62, ceu-e-clima-real.md §5.6); nulo usa o vento procedural. */
  real: WorldWindState | null;
  actorsVersion: number;
  lastGustX: number;
  lastGustY: number;
  lastBendX: number;
  lastBendY: number;
  windVersion: number;
}

const WIND_SEED = getWorldMapLayout(DEFAULT_WORLD_MAP_ID).terrainSeed;
const STATES = new WeakMap<Scene, GrassWindScene>();

function stateFor(scene: Scene): GrassWindScene {
  let state = STATES.get(scene);
  if (!state) {
    const gust = new Vector4(0, 0, 1 / WORLD_WIND.GUST_SIZE_M, WORLD_WIND.GUST_GAIN);
    const actors = Array.from({ length: GRASS_WIND.ACTOR_SLOTS * 4 }, () => 0);
    state = {
      actors,
      gust,
      bend: new Vector2(0, 0),
      lastSec: 0,
      real: null,
      actorsVersion: 1,
      lastGustX: Number.NaN,
      lastGustY: Number.NaN,
      lastBendX: Number.NaN,
      lastBendY: Number.NaN,
      windVersion: 1,
    };
    STATES.set(scene, state);
  }
  return state;
}

/** Calcula o vento do quadro uma vez por cena; as rajadas andam na direção do vento. */
export function stepGrassWind(scene: Scene, nowMs: number): void {
  const state = stateFor(scene);
  const nowSec = nowMs / 1000;
  const wind = state.real ?? windBaseAt(WIND_SEED, nowSec);
  const dtSec = state.lastSec > 0 ? Math.min(0.25, nowSec - state.lastSec) : 0;
  const front = (wind.speedMps * WORLD_WIND.GUST_FRONT_SHARE * dtSec) / WORLD_WIND.GUST_SIZE_M;
  state.gust.x = (state.gust.x + wind.dirX * front) % GRASS_WIND.GUST_CELLS;
  state.gust.y = (state.gust.y + wind.dirZ * front) % GRASS_WIND.GUST_CELLS;
  const bend = GRASS_WIND.MAX_TIP_BEND_M * windResponse(wind.speedMps);
  state.bend.set(wind.dirX * bend, wind.dirZ * bend);
  if (
    state.gust.x !== state.lastGustX ||
    state.gust.y !== state.lastGustY ||
    state.bend.x !== state.lastBendX ||
    state.bend.y !== state.lastBendY
  ) {
    state.lastGustX = state.gust.x;
    state.lastGustY = state.gust.y;
    state.lastBendX = state.bend.x;
    state.lastBendY = state.bend.y;
    state.windVersion += 1;
  }
  state.lastSec = nowSec;
}

/** Troca a direção e a força base pelo vento real da região (ou volta ao procedural com nulo). */
export function setRealWind(scene: Scene, wind: WorldWindState | null): void {
  stateFor(scene).real = wind;
}

export function grassWindVersions(scene: Scene): {
  readonly windVersion: number;
  readonly actorsVersion: number;
} {
  const state = stateFor(scene);
  return { windVersion: state.windVersion, actorsVersion: state.actorsVersion };
}

export function isGrassWindMoving(scene: Scene): boolean {
  const { bend } = stateFor(scene);
  return bend.x * bend.x + bend.y * bend.y > 0.0001 * 0.0001;
}

export function applyGrassWind(
  scene: Scene,
  material: ShaderMaterial,
  opts?: { readonly wind?: boolean; readonly actors?: boolean },
): void {
  const state = stateFor(scene);
  if (opts?.wind !== false) {
    material.setVector4('windGust', state.gust);
    material.setVector2('windBend', state.bend);
  }
  if (opts?.actors !== false) material.setArray4('grassActors', state.actors);
}

/** Quem dobra a grama: o herói e os vizinhos mais próximos (até 8). */
export function setGrassActors(scene: Scene, positions: readonly WorldVector3[]): void {
  const state = stateFor(scene);
  const { actors } = state;
  const count = Math.min(positions.length, GRASS_WIND.ACTOR_SLOTS);
  let changed = false;
  for (let i = 0; i < GRASS_WIND.ACTOR_SLOTS; i += 1) {
    const base = i * 4;
    const p = i < count ? positions[i] : undefined;
    const nx = p ? p.x : 0;
    const nz = p ? p.z : 0;
    const nr = p ? GRASS_WIND.ACTOR_RADIUS_M : 0;
    if (actors[base] !== nx || actors[base + 1] !== nz || actors[base + 2] !== nr) {
      actors[base] = nx;
      actors[base + 1] = nz;
      actors[base + 2] = nr;
      actors[base + 3] = 0;
      changed = true;
    }
  }
  if (changed) state.actorsVersion += 1;
}
