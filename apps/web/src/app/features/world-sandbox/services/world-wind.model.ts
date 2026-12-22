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
}

const WIND_SEED = getWorldMapLayout(DEFAULT_WORLD_MAP_ID).terrainSeed;
const STATES = new WeakMap<Scene, GrassWindScene>();

function stateFor(scene: Scene): GrassWindScene {
  let state = STATES.get(scene);
  if (!state) {
    const gust = new Vector4(0, 0, 1 / WORLD_WIND.GUST_SIZE_M, WORLD_WIND.GUST_GAIN);
    const actors = Array.from({ length: GRASS_WIND.ACTOR_SLOTS * 4 }, () => 0);
    state = { actors, gust, bend: new Vector2(0, 0), lastSec: 0, real: null };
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
  state.lastSec = nowSec;
}

/** Troca a direção e a força base pelo vento real da região (ou volta ao procedural com nulo). */
export function setRealWind(scene: Scene, wind: WorldWindState | null): void {
  stateFor(scene).real = wind;
}

export function applyGrassWind(scene: Scene, material: ShaderMaterial): void {
  const state = stateFor(scene);
  material.setVector4('windGust', state.gust);
  material.setArray4('grassActors', state.actors);
  material.setVector2('windBend', state.bend);
}

/** Quem dobra a grama: o herói e os vizinhos mais próximos (até 8). */
export function setGrassActors(scene: Scene, positions: readonly WorldVector3[]): void {
  const { actors } = stateFor(scene);
  actors.fill(0);
  const count = Math.min(positions.length, GRASS_WIND.ACTOR_SLOTS);
  for (let i = 0; i < count; i += 1) {
    const p = positions[i];
    if (!p) continue;
    const base = i * 4;
    actors[base] = p.x;
    actors[base + 1] = p.z;
    actors[base + 2] = GRASS_WIND.ACTOR_RADIUS_M;
  }
}
