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
  let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1);
  h = Math.imul(h ^ Math.imul(c, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(d, 0xc2b2ae35);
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
  // Com a cobertura subindo as nuvens crescem e encostam umas nas outras, fechando o céu.
  const radius = lerp(rule.radiusM, r(2)) * (0.55 + 1.05 * cover);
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

/** Parte do teto de nuvens de cada camada (as baixas são menores e mais numerosas). */
const LAYER_BUDGET: Readonly<Record<CloudLayer, number>> = { low: 0.55, mid: 0.28, high: 0.17 };

interface LayerSearch {
  readonly rule: LayerRule;
  readonly layerIndex: number;
  readonly frameX: number;
  readonly frameZ: number;
  readonly radius: number;
  readonly cover: number;
  readonly timeS: number;
}

/** Nuvens de uma camada dentro do círculo, das mais perto para as mais longe, até a cota. */
function layerClouds(search: LayerSearch): WorldCloud[] {
  const { rule, frameX, frameZ } = search;
  const span = Math.ceil(search.radius / rule.cellM);
  const ox = Math.floor(frameX / rule.cellM);
  const oz = Math.floor(frameZ / rule.cellM);
  const found: { cloud: WorldCloud; distance: number }[] = [];
  for (let dz = -span; dz <= span; dz += 1) {
    for (let dx = -span; dx <= span; dx += 1) {
      if (dx * dx + dz * dz > (span + 1) * (span + 1)) continue;
      const cloud = cloudInCell({ ...search, cx: ox + dx, cz: oz + dz });
      if (cloud) {
        const distance = (cloud.frameX - frameX) ** 2 + (cloud.frameZ - frameZ) ** 2;
        found.push({ cloud, distance });
      }
    }
  }
  const quota = Math.round(CLOUD_FIELD.MAX_CLOUDS * LAYER_BUDGET[rule.layer]);
  found.sort((a, b) => a.distance - b.distance);
  return found.slice(0, quota).map((item) => item.cloud);
}

/**
 * Nuvens em volta de um ponto, das baixas às altas, com a cobertura real de cada camada. Cada
 * camada tem a sua cota do teto e guarda as mais perto, para nenhum lado ficar sem nuvem.
 */
export function cloudsInRegion(query: CloudRegionQuery): WorldCloud[] {
  const drift = cloudDriftAt(query.timeMs);
  const frameX = query.centerX - drift.x;
  const frameZ = query.centerZ - drift.z;
  const radius = query.radiusM ?? CLOUD_FIELD.REGION_RADIUS_M;
  return LAYER_RULES.flatMap((rule, layerIndex) => {
    const cover = Math.min(1, Math.max(0, query.cover[rule.layer]));
    if (cover <= 0) return [];
    return layerClouds({
      rule,
      layerIndex,
      frameX,
      frameZ,
      radius,
      cover,
      timeS: query.timeMs / 1000,
    });
  });
}

/** Espessura (m) a partir da qual a nuvem começa a ficar carregada e onde fica cheia de água. */
const CHARGE_THICKNESS_M: readonly [number, number] = [400, 1_200];

/**
 * Quanto a nuvem está carregada (0 a 1): as grossas e crescidas seguram água e escurecem por
 * baixo; as finas nunca chovem (pedido do responsável, 26/12: nuvens que se juntam, ficam
 * carregadas e viram chuva). O cirro alto nunca carrega.
 */
export function cloudCharge(cloud: WorldCloud): number {
  if (cloud.layer === 'high') return 0;
  const [thin, full] = CHARGE_THICKNESS_M;
  const t = Math.min(1, Math.max(0, (cloud.topM - cloud.baseM - thin) / (full - thin)));
  return t * t * (3 - 2 * t) * Math.min(1, cloud.life * 1.6);
}

/** Camadas que chovem: as baixas (cúmulo, nimbo) e as médias grossas. */
const RAINY_LAYERS: ReadonlySet<CloudLayer> = new Set<CloudLayer>(['low', 'mid']);

/**
 * Quanto da chuva real cai neste ponto (0 a 1): só embaixo de uma nuvem carregada
 * (`cloudCharge`), mais forte no miolo e no meio da vida dela. Acima da base da nuvem não chove em volta de quem voa.
 * `frameX/frameZ` estão no referencial das nuvens (posição no mundo menos `cloudDriftAt`).
 */
export function precipitationShareAt(
  clouds: readonly WorldCloud[],
  frameX: number,
  frameZ: number,
  altitudeM: number,
): number {
  let share = 0;
  for (const cloud of clouds) {
    if (!RAINY_LAYERS.has(cloud.layer) || altitudeM >= cloud.baseM) continue;
    const dx = (frameX - cloud.frameX) / cloud.radiusXM;
    const dz = (frameZ - cloud.frameZ) / cloud.radiusZM;
    const reach = Math.hypot(dx, dz);
    if (reach >= 1) continue;
    const core = 1 - Math.max(0, (reach - 0.55) / 0.45);
    share = Math.max(share, core * core * cloudCharge(cloud));
  }
  return share;
}
