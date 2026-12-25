import { type WorldBiome, dominantBiome, sampleBiomeWeights } from './world-biome-field';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { sampleSurfaceHeight } from './world-terrain-surface';
import { lifeskillActionSeconds, lifeskillActionXp } from './crafting-rules';
import { TOOL_TIERS, type ToolTier } from './item-catalog';
import { RARITY_TIER_SPECS, type RarityTier } from './item-rarity';

export { TOOL_TIERS, type ToolTier } from './item-catalog';
export {
  RARITY_TIER_SPECS,
  materialQuality,
  pickRarityTier,
  rarityChances,
  type RarityTier,
  type RollableRarityTier,
} from './item-rarity';

/** Regras autoritativas de coleta. Fonte: docs/design-de-jogo/lifeskills-e-coleta.md. */
export const GATHER_RULES = {
  REACH_M: 2.5,
  MIN_TIME_FACTOR: 0.5,
  MAX_TIME_FACTOR: 2,
  TIME_FACTOR_PER_RANK: 0.01,
  STAMINA_PER_RARITY_RANK: 0.25,
  BASE_XP: 10,
  XP_GAP_DIVISOR: 50,
  MIN_XP_FACTOR: 0.2,
  MAX_XP_FACTOR: 1.5,
  QUANTITY_PER_RANK: 0.01,
  MAX_SKILL_RANK: 100,
  MAX_ACTIONS_PER_SEC: 2,
  FISHING_PULL_WINDOW_MS: 600,
  LOCK_GRACE_MS: 2_000,
  REGION_SIZE_M: 1_000,
  CHUNK_SIZE_M: 64,
  NODES_PER_CHUNK: 4,
} as const;

export const GATHER_NODE_KINDS = ['woodcutting', 'mining', 'foraging'] as const;
export type GatherNodeKind = (typeof GATHER_NODE_KINDS)[number];

export interface RespawnRangeMs {
  readonly min: number;
  readonly max: number;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Tempo de retorno de cada raridade (ms). */
export const GATHER_RESPAWN_MS: Readonly<Record<RarityTier, RespawnRangeMs>> = {
  comum: { min: 2 * MINUTE_MS, max: 5 * MINUTE_MS },
  incomum: { min: 5 * MINUTE_MS, max: 10 * MINUTE_MS },
  raro: { min: 15 * MINUTE_MS, max: 30 * MINUTE_MS },
  ultraRaro: { min: HOUR_MS, max: 3 * HOUR_MS },
  lendario: { min: 12 * HOUR_MS, max: 24 * HOUR_MS },
  unico: { min: 7 * DAY_MS, max: 7 * DAY_MS },
};

/** Posto recomendado por nível de raridade. */
export const GATHER_RECOMMENDED_RANKS: Readonly<Record<RarityTier, number>> = {
  comum: 0,
  incomum: 10,
  raro: 25,
  ultraRaro: 45,
  lendario: 70,
  unico: 50,
};

/** Ferramenta mínima por raridade (`null` = qualquer, inclusive à mão). */
export const GATHER_MIN_TOOL_TIER: Readonly<Record<RarityTier, ToolTier | null>> = {
  comum: null,
  incomum: 'pedra',
  raro: 'ferro',
  ultraRaro: 'aco',
  lendario: 'obraPrima',
  unico: 'aco',
};

/** Teto máximo de raridades altas por região de 1 km × 1 km. */
export const REGIONAL_RARITY_CAPS = { lendario: 1, ultraRaro: 3 } as const;

export interface GatherNodeDef {
  readonly nodeId: string;
  readonly kind: GatherNodeKind;
  readonly skillId: GatherNodeKind;
  readonly itemId: string;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly biome: WorldBiome;
  readonly baseSec: number;
  readonly baseStamina: number;
  readonly baseQuantity: number;
  readonly affinity: number;
  readonly regionKey: string;
}

export interface GatherChunkCoords {
  readonly cx: number;
  readonly cz: number;
}

export interface GatherNodeCoords extends GatherChunkCoords {
  readonly slot: number;
}

/** `kind|itemId|baseSec|baseStamina|baseQuantity|affinity` */
type ResourceTemplate = readonly [GatherNodeKind, string, number, number, number, number];

const BIOME_RESOURCES: Readonly<Record<WorldBiome, readonly ResourceTemplate[]>> = {
  campo: [
    ['foraging', 'flor_campo', 2, 2, 2, 1.15],
    ['foraging', 'fibra_capim', 2, 2, 3, 1.2],
    ['woodcutting', 'tora_carvalho', 8, 12, 2, 0.9],
  ],
  campoFlorido: [
    ['foraging', 'flor_campo', 2, 2, 3, 1.4],
    ['foraging', 'erva_medicinal', 2.5, 2, 2, 1.25],
    ['foraging', 'fibra_capim', 2, 2, 2, 1],
  ],
  floresta: [
    ['woodcutting', 'tora_carvalho', 8, 12, 3, 1.25],
    ['woodcutting', 'tora_pinheiro', 8, 12, 3, 1.15],
    ['foraging', 'cogumelo_pardo', 2.5, 2, 2, 1.2],
    ['foraging', 'resina_pinheiro', 3, 3, 2, 1.1],
  ],
  bosque: [
    ['woodcutting', 'tora_betula', 7, 10, 2, 1.2],
    ['woodcutting', 'tora_ipe', 10, 12, 2, 1.05],
    ['foraging', 'seiva_bordo', 3.5, 3, 2, 1.15],
    ['foraging', 'orelha_de_pau', 2.5, 2, 2, 1.1],
  ],
  planicie: [
    ['foraging', 'fibra_capim', 2, 2, 3, 1.25],
    ['mining', 'pedra', 5, 10, 2, 0.85],
    ['foraging', 'erva_medicinal', 2.5, 2, 1, 1],
  ],
  capimAlto: [
    ['foraging', 'fibra_capim', 2, 2, 4, 1.35],
    ['foraging', 'junco', 2.5, 2, 2, 1.1],
    ['woodcutting', 'tora_salgueiro', 7, 10, 2, 0.85],
  ],
  pantano: [
    ['foraging', 'musgo', 2, 2, 3, 1.35],
    ['foraging', 'junco', 2.5, 2, 3, 1.3],
    ['woodcutting', 'tora_salgueiro', 7, 10, 2, 1.15],
    ['mining', 'argila', 4.5, 8, 2, 1.1],
  ],
  pedreira: [
    ['mining', 'pedra', 5, 10, 3, 1.35],
    ['mining', 'minerio_cobre', 5, 10, 2, 1.25],
    ['mining', 'minerio_estanho', 5, 10, 2, 1.15],
    ['mining', 'minerio_ferro', 6, 10, 2, 1.1],
  ],
  deserto: [
    ['mining', 'pedra', 5, 10, 2, 1],
    ['mining', 'minerio_cobre', 5, 10, 2, 1.05],
    ['mining', 'argila', 4.5, 8, 2, 0.9],
  ],
  vulcanico: [
    ['mining', 'minerio_ferro', 6, 10, 2, 1.35],
    ['mining', 'minerio_prata', 7, 12, 1, 1.25],
    ['mining', 'pedra', 5, 10, 3, 1.1],
  ],
};

const NODE_ID_PATTERN = /^g:(-?\d{1,6}):(-?\d{1,6}):(\d{1,2})$/;
const MIN_LAND_HEIGHT_M = 0.2;
const UINT32_SCALE = 4_294_967_296;

/** Duração da coleta em segundos (reaproveita regra unificada de lifeskill). */
export function gatherDurationSec(
  baseSec: number,
  skillRank: number,
  recommendedRank: number,
): number {
  return lifeskillActionSeconds(baseSec, skillRank, recommendedRank);
}

/** Custo de stamina da coleta ajustado pela raridade da fonte. */
export function gatherStaminaCost(baseCost: number, rarityRank: number): number {
  return (
    Math.max(0, baseCost) * (1 + GATHER_RULES.STAMINA_PER_RARITY_RANK * Math.max(0, rarityRank))
  );
}

/** XP ganho por coleta (reaproveita regra unificada de lifeskill). */
export function gatherXpGain(
  rarityRank: number,
  skillRank: number,
  recommendedRank: number,
): number {
  return lifeskillActionXp(rarityRank, skillRank, recommendedRank);
}

/** Quantidade colhida com bônus linear do posto da skill. */
export function gatherQuantity(baseQuantity: number, skillRank: number): number {
  return Math.max(
    1,
    Math.floor(
      Math.max(0, baseQuantity) * (1 + GATHER_RULES.QUANTITY_PER_RANK * Math.max(0, skillRank)),
    ),
  );
}

/** Verifica se o ator está no alcance máximo de coleta respeitando o wrap do mapa. */
export function isWithinGatherRange(
  layout: WorldMapLayout,
  actorPos: PlanarPoint,
  nodePos: PlanarPoint,
): boolean {
  const delta = wrappedPlanarDelta(layout, actorPos, nodePos);
  return Math.hypot(delta.x, delta.z) <= GATHER_RULES.REACH_M;
}

/** Chave da região de 1 km × 1 km usada para limitar raridades altas. */
export function gatherRegionKey(x: number, z: number): string {
  return `${Math.floor(x / GATHER_RULES.REGION_SIZE_M)}:${Math.floor(z / GATHER_RULES.REGION_SIZE_M)}`;
}

/** Tempo de respawn determinístico dentro da faixa da raridade. */
export function gatherRespawnMs(tier: RarityTier, roll = 0): number {
  const range = GATHER_RESPAWN_MS[tier];
  return Math.round(range.min + (range.max - range.min) * Math.min(1, Math.max(0, roll)));
}

/** Coordenadas de chunk de coleta para uma posição planar do mundo. */
export function gatherChunkForPosition(x: number, z: number): GatherChunkCoords {
  return {
    cx: Math.floor(x / GATHER_RULES.CHUNK_SIZE_M),
    cz: Math.floor(z / GATHER_RULES.CHUNK_SIZE_M),
  };
}

/** Constrói o identificador canônico de um ponto de coleta. */
export function formatGatherNodeId(cx: number, cz: number, slot: number): string {
  return `g:${cx}:${cz}:${slot}`;
}

/** Faz o parse estrito do identificador de ponto de coleta. */
export function gatherNodeCoordsFromId(nodeId: string): GatherNodeCoords | null {
  const match = NODE_ID_PATTERN.exec(nodeId);
  if (!match) return null;
  const cx = Number.parseInt(match[1] ?? '', 10);
  const cz = Number.parseInt(match[2] ?? '', 10);
  const slot = Number.parseInt(match[3] ?? '', 10);
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cz) ||
    slot < 0 ||
    slot >= GATHER_RULES.NODES_PER_CHUNK
  )
    return null;
  return { cx, cz, slot };
}

/** Confere se o nível de ferramenta atende à raridade da fonte. */
export function canToolGatherTier(toolTier: ToolTier | null, nodeTier: RarityTier): boolean {
  const required = GATHER_MIN_TOOL_TIER[nodeTier];
  if (required === null) return true;
  if (toolTier === null) return false;
  return TOOL_TIERS.indexOf(toolTier) >= TOOL_TIERS.indexOf(required);
}

function hashSeed(a: number, b: number, c: number, d: number): number {
  let h = Math.trunc(a * 374_761_393 + b * 668_265_263 + c * 2_147_483_647 + d * 1_274_126_177);
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / UINT32_SCALE;
}

/** Gera de forma determinística os pontos de coleta válidos de um chunk. */
export function gatherNodesInChunk(
  layout: WorldMapLayout,
  cx: number,
  cz: number,
): readonly GatherNodeDef[] {
  const size = GATHER_RULES.CHUNK_SIZE_M;
  const seed = Math.round(layout.terrainSeed * 100);
  const nodes: GatherNodeDef[] = [];

  for (let slot = 0; slot < GATHER_RULES.NODES_PER_CHUNK; slot += 1) {
    const ux = hashSeed(seed, cx, cz, slot * 3 + 1);
    const uz = hashSeed(seed, cx, cz, slot * 3 + 2);
    const ur = hashSeed(seed, cx, cz, slot * 3 + 3);
    const x = Number((cx * size + (0.1 + ux * 0.8) * size).toFixed(2));
    const z = Number((cz * size + (0.1 + uz * 0.8) * size).toFixed(2));
    const point = { x, z };
    const weights = sampleBiomeWeights(layout, point);
    const y = sampleSurfaceHeight(layout, point, weights);
    if (y < layout.waterLevelM + MIN_LAND_HEIGHT_M) continue;

    const biome = dominantBiome(weights);
    const templates = BIOME_RESOURCES[biome];
    const template = templates[Math.floor(ur * templates.length) % templates.length];
    if (!template) continue;
    const [kind, itemId, baseSec, baseStamina, baseQuantity, affinity] = template;
    nodes.push({
      nodeId: formatGatherNodeId(cx, cz, slot),
      kind,
      skillId: kind,
      itemId,
      position: { x, y: Number(y.toFixed(2)), z },
      biome,
      baseSec,
      baseStamina,
      baseQuantity,
      affinity,
      regionKey: gatherRegionKey(x, z),
    });
  }
  return nodes;
}

/** Impõe tetos regionais por 1 km²: >1 `lendario` → `ultraRaro`; >3 `ultraRaro` → `raro`. */
export function enforceRegionalRarityCaps<
  T extends { readonly regionKey: string; readonly tier: RarityTier },
>(entries: readonly T[]): readonly T[] {
  const counts = new Map<string, { lendario: number; ultraRaro: number }>();
  return entries.map((entry) => {
    let bucket = counts.get(entry.regionKey);
    if (!bucket) {
      bucket = { lendario: 0, ultraRaro: 0 };
      counts.set(entry.regionKey, bucket);
    }
    let tier = entry.tier;
    if (tier === 'lendario') {
      if (bucket.lendario >= REGIONAL_RARITY_CAPS.lendario) tier = 'ultraRaro';
      else bucket.lendario += 1;
    }
    if (tier === 'ultraRaro') {
      if (bucket.ultraRaro >= REGIONAL_RARITY_CAPS.ultraRaro) tier = 'raro';
      else bucket.ultraRaro += 1;
    }
    return tier === entry.tier ? entry : { ...entry, tier };
  });
}

/** Helper conveniente que retorna o rank numérico da raridade. */
export function gatherRarityRank(tier: RarityTier): number {
  return RARITY_TIER_SPECS[tier].rank;
}
