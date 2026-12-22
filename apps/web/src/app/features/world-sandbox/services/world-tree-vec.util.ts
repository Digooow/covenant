/** Vetor 3D simples para o gerador de árvores (sem Babylon: roda em teste e em worker). */
export type Vec3 = readonly [number, number, number];

export const UP: Vec3 = [0, 1, 0];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function normalize(a: Vec3): Vec3 {
  const len = length(a);
  return len > 1e-9 ? scale(a, 1 / len) : UP;
}

export const lerp = (from: Vec3, to: Vec3, t: number): Vec3 => add(from, scale(sub(to, from), t));

/** Um vetor qualquer perpendicular a `a` (a precisa ser unitário). */
export function anyPerpendicular(a: Vec3): Vec3 {
  const helper: Vec3 = Math.abs(a[1]) < 0.9 ? UP : [1, 0, 0];
  return normalize(cross(a, helper));
}

/** Gira `v` em volta do eixo unitário `axis` (fórmula de Rodrigues). */
export function rotateAround(v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const term1 = scale(v, cos);
  const term2 = scale(cross(axis, v), sin);
  const term3 = scale(axis, dot(axis, v) * (1 - cos));
  return add(add(term1, term2), term3);
}

/** Sorteio com semente (mulberry32): a mesma árvore sai igual em todo aparelho. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Direção aleatória uniforme na esfera. */
export function randomUnit(rand: () => number): Vec3 {
  const z = rand() * 2 - 1;
  const angle = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(angle), z, r * Math.sin(angle)];
}
