/**
 * Campo de nuvens do planeta (MEL-71, docs/38-ceu-atmosfera-nuvens-e-agua.md §8): nuvens são
 * elementos do mundo, não pintura do céu. Cada nuvem tem lugar, base, topo, tamanho, camada e
 * vida (nasce, cresce e se desfaz), sorteados de forma determinística pelo relógio e pela
 * cobertura real da região, então dois clientes no mesmo instante veem as mesmas nuvens.
 * Elas andam com um vento de altitude que gira devagar ao longo dos dias.
 */
export type CloudLayer = 'low' | 'mid' | 'high';

export interface CloudCover {
  readonly low: number;
  readonly mid: number;
  readonly high: number;
}

export interface WorldCloud {
  /** Centro no referencial que anda com o vento (some `cloudDriftAt` para achar o lugar). */
  readonly frameX: number;
  readonly frameZ: number;
  readonly baseM: number;
  readonly topM: number;
  readonly radiusXM: number;
  readonly radiusZM: number;
  readonly layer: CloudLayer;
  /** 0 a 1, para variar a forma de cada nuvem. */
  readonly seed: number;
  /** 0 a 1: quanto da nuvem já cresceu (sobe ao nascer, desce ao se desfazer). */
  readonly life: number;
}

interface LayerRule {
  readonly layer: CloudLayer;
  readonly cellM: number;
  readonly baseM: readonly [number, number];
  readonly thicknessM: readonly [number, number];
  readonly radiusM: readonly [number, number];
  /** Achatamento horizontal (1 = redonda vista de cima). */
  readonly stretch: number;
  readonly lifeS: readonly [number, number];
}

const LAYER_RULES: readonly LayerRule[] = [
  {
    layer: 'low',
    cellM: 1_400,
    baseM: [1_200, 1_900],
    thicknessM: [500, 1_600],
    radiusM: [350, 900],
    stretch: 1.3,
    lifeS: [2_400, 5_400],
  },
  {
    layer: 'mid',
    cellM: 2_600,
    baseM: [3_000, 4_200],
    thicknessM: [300, 700],
    radiusM: [800, 2_000],
    stretch: 1.8,
    lifeS: [3_600, 9_000],
  },
  {
    layer: 'high',
    cellM: 3_400,
    baseM: [7_500, 9_000],
    thicknessM: [150, 400],
    radiusM: [1_200, 3_000],
    stretch: 3,
    lifeS: [5_400, 14_400],
  },
];

export const CLOUD_FIELD = {
  /** Vento de altitude (m/s) e quanto tempo ele leva para dar uma volta completa. */
  UPPER_WIND_MPS: 9,
  UPPER_WIND_TURN_S: 9 * 24 * 3_600,
  /** Até onde as nuvens existem em volta do jogador (m) e o teto de quantas desenhar. */
  REGION_RADIUS_M: 30_000,
  MAX_CLOUDS: 900,
  LAYERS: LAYER_RULES,
} as const;

/** Deslocamento (m) das nuvens no instante: integral exata do vento de altitude que gira. */
export function cloudDriftAt(timeMs: number): { readonly x: number; readonly z: number } {
  const turn = (2 * Math.PI) / CLOUD_FIELD.UPPER_WIND_TURN_S;
  const angle = (timeMs / 1000) * turn;
  const reach = CLOUD_FIELD.UPPER_WIND_MPS / turn;
  return { x: reach * Math.sin(angle), z: reach * (1 - Math.cos(angle)) };
}

function hash(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ Math.imul(c | 0, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(d | 0, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4_294_967_296;
}

function lerp(range: readonly [number, number], t: number): number {
  return range[0] + (range[1] - range[0]) * t;
}

interface CellQuery {
  readonly rule: LayerRule;
  readonly layerIndex: number;
  readonly cx: number;
  readonly cz: number;
  readonly cover: number;
  readonly timeS: number;
}

function cloudInCell(q: CellQuery): WorldCloud | null {
  const { rule, layerIndex, cx, cz, cover, timeS } = q;
  const lifeS = lerp(rule.lifeS, hash(cx, cz, layerIndex, 7));
  const clock = timeS / lifeS + hash(cx, cz, layerIndex, 11);
  const cycle = Math.floor(clock);
  if (hash(cx, cz, layerIndex, cycle) >= cover) return null;
  const phase = clock - cycle;
  const r = (salt: number): number => hash(cx * 31 + salt, cz * 17 - salt, layerIndex, cycle);
  const base = lerp(rule.baseM, r(1));
  const radius = lerp(rule.radiusM, r(2)) * (0.7 + 0.6 * cover);
  const turn = r(3) < 0.5;
  return {
    frameX: (cx + 0.15 + 0.7 * r(4)) * rule.cellM,
    frameZ: (cz + 0.15 + 0.7 * r(5)) * rule.cellM,
    baseM: base,
    topM: base + lerp(rule.thicknessM, r(6)) * (0.6 + 0.4 * cover),
    radiusXM: turn ? radius * rule.stretch : radius,
    radiusZM: turn ? radius : radius * rule.stretch,
    layer: rule.layer,
    seed: r(8),
    life: Math.sqrt(Math.sin(Math.PI * phase)),
  };
}

export interface CloudRegionQuery {
  readonly centerX: number;
  readonly centerZ: number;
  readonly timeMs: number;
  readonly cover: CloudCover;
  readonly radiusM?: number;
}

/** Nuvens em volta de um ponto, das baixas às altas, com a cobertura real de cada camada. */
export function cloudsInRegion(query: CloudRegionQuery): WorldCloud[] {
  const drift = cloudDriftAt(query.timeMs);
  const frameX = query.centerX - drift.x;
  const frameZ = query.centerZ - drift.z;
  const radius = query.radiusM ?? CLOUD_FIELD.REGION_RADIUS_M;
  const clouds: WorldCloud[] = [];
  LAYER_RULES.forEach((rule, layerIndex) => {
    const cover = Math.min(1, Math.max(0, query.cover[rule.layer]));
    if (cover <= 0) return;
    const span = Math.ceil(radius / rule.cellM);
    const ox = Math.floor(frameX / rule.cellM);
    const oz = Math.floor(frameZ / rule.cellM);
    for (let dz = -span; dz <= span; dz += 1) {
      for (let dx = -span; dx <= span; dx += 1) {
        if (clouds.length >= CLOUD_FIELD.MAX_CLOUDS) return;
        const cloud = cloudInCell({
          rule,
          layerIndex,
          cx: ox + dx,
          cz: oz + dz,
          cover,
          timeS: query.timeMs / 1000,
        });
        if (cloud) clouds.push(cloud);
      }
    }
  });
  return clouds;
}
