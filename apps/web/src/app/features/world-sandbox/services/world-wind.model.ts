import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_WIND,
  type WorldVector3,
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

export const GRASS_WIND_GLSL = `
uniform vec4 windGust;
uniform vec4 grassActors[${GRASS_WIND.ACTOR_SLOTS}];
float windHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float windNoise(vec2 p) {
  vec2 i = mod(floor(p), ${GRASS_WIND.GUST_CELLS}.0);
  vec2 j = mod(i + 1.0, ${GRASS_WIND.GUST_CELLS}.0);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(windHash(i), windHash(vec2(j.x, i.y)), f.x), mix(windHash(vec2(i.x, j.y)), windHash(j), f.x), f.y);
}
vec3 grassDisplacement(vec2 root, float h, float bladeH) {
  float gust = smoothstep(0.35, 0.85, windNoise(root * windGust.z - windGust.xy));
  vec2 wind = windBend * (1.0 + windGust.w * gust);
  vec2 push = vec2(0.0);
  float press = 0.0;
  for (int i = 0; i < ${GRASS_WIND.ACTOR_SLOTS}; i++) {
    vec2 away = root - grassActors[i].xy;
    float r = grassActors[i].z;
    float k = r > 0.0 ? 1.0 - smoothstep(0.3 * r, r, length(away)) : 0.0;
    push += normalize(away + vec2(0.0001)) * k;
    press = max(press, k);
  }
  return vec3(wind * (1.0 - press) + push * 0.8 * bladeH, -0.5 * h * press * bladeH);
}
`;

interface GrassWindScene {
  readonly actors: number[];
  readonly gust: Vector4;
  readonly bend: Vector2;
  lastSec: number;
}

const WIND_SEED = getWorldMapLayout(DEFAULT_WORLD_MAP_ID).terrainSeed;
const STATES = new WeakMap<Scene, GrassWindScene>();

function stateFor(scene: Scene): GrassWindScene {
  let state = STATES.get(scene);
  if (!state) {
    const gust = new Vector4(0, 0, 1 / WORLD_WIND.GUST_SIZE_M, WORLD_WIND.GUST_GAIN);
    const actors = Array.from({ length: GRASS_WIND.ACTOR_SLOTS * 4 }, () => 0);
    state = { actors, gust, bend: new Vector2(0, 0), lastSec: 0 };
    STATES.set(scene, state);
  }
  return state;
}

/** Calcula o vento do quadro uma vez por cena; as rajadas andam na direção do vento. */
export function stepGrassWind(scene: Scene, nowMs: number): void {
  const state = stateFor(scene);
  const nowSec = nowMs / 1000;
  const wind = windBaseAt(WIND_SEED, nowSec);
  const dtSec = state.lastSec > 0 ? Math.min(0.25, nowSec - state.lastSec) : 0;
  const front = (wind.speedMps * WORLD_WIND.GUST_FRONT_SHARE * dtSec) / WORLD_WIND.GUST_SIZE_M;
  state.gust.x = (state.gust.x + wind.dirX * front) % GRASS_WIND.GUST_CELLS;
  state.gust.y = (state.gust.y + wind.dirZ * front) % GRASS_WIND.GUST_CELLS;
  const bend = GRASS_WIND.MAX_TIP_BEND_M * windResponse(wind.speedMps);
  state.bend.set(wind.dirX * bend, wind.dirZ * bend);
  state.lastSec = nowSec;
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
  positions.slice(0, GRASS_WIND.ACTOR_SLOTS).forEach((p, i) => {
    actors.splice(i * 4, 3, p.x, p.z, GRASS_WIND.ACTOR_RADIUS_M);
  });
}
