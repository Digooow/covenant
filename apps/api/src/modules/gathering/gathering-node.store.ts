import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  GATHER_RECOMMENDED_RANKS,
  GATHER_RULES,
  type GatherError,
  type GatherErrorCode,
  type GatherNodeDef,
  type GatherNodeKind,
  INVENTORY_RULES,
  type InventoryEntry,
  type RarityTier,
  TOOL_TIERS,
  type ToolKind,
  type ToolTier,
  addItemToInventory,
  canToolGatherTier,
  gatherDurationSec,
  gatherQuantity,
  gatherRarityRank,
  gatherStaminaCost,
  gatherXpGain,
  getItemDef,
  materialQuality,
  pickRarityTier,
  rarityChances,
  toolTierRank,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import {
  CLAIM_GATHER_NODE_LUA_SCRIPT,
  COMPLETE_GATHER_NODE_LUA_SCRIPT,
  RELEASE_GATHER_NODE_LUA_SCRIPT,
} from '../../infra/redis-lua.scripts';
import { RedisService } from '../../infra/redis.service';

const MS_PER_SECOND = 1000;
const MIN_STATE_TTL_SEC = 7 * 24 * 60 * 60;
const STATE_TTL_GRACE_SEC = 24 * 60 * 60;
const UINT32_SCALE = 4_294_967_296;
const RARITY_HMAC_PURPOSE = 'gather-rarity-v1';
const TOOL_BONUS_PER_TIER = 3;

const GATHER_ERROR_MESSAGES: Readonly<Record<GatherErrorCode, string>> = {
  invalid_request: 'Pedido de coleta inválido.',
  unauthenticated: 'Entre na conta antes de coletar recursos.',
  rate_limited: 'Muitas ações de coleta em sequência. Aguarde um instante.',
  not_in_world: 'Entre no mundo antes de coletar recursos.',
  character_not_found: 'Personagem não encontrado para esta conta.',
  unknown_node: 'Ponto de coleta inexistente.',
  too_far: 'Chegue a até 2,5 m do ponto para coletar.',
  depleted: 'Este ponto já foi coletado e está regenerando.',
  busy: 'Outro jogador já está coletando neste ponto.',
  tool_required: 'Ferramenta inadequada para a raridade deste ponto.',
  insufficient_stamina: 'Fôlego insuficiente para iniciar esta coleta.',
  inventory_full: 'A mochila não tem espaço para este material.',
  not_found: 'Nenhuma coleta ativa para cancelar.',
  conflict: 'Estado mudou durante a coleta. Tente novamente.',
  unavailable: 'Coleta indisponível no momento. Tente novamente.',
};

const MATCHING_TOOLS: Readonly<Record<GatherNodeKind, readonly ToolKind[]>> = {
  woodcutting: ['machado', 'multiuso'],
  mining: ['picareta', 'pa', 'multiuso'],
  foraging: ['facaColeta', 'baldeSeiva', 'multiuso'],
};

export type GatherClaimResult =
  | { readonly status: 'claimed'; readonly epoch: number }
  | { readonly status: 'depleted'; readonly respawnAtMs: number }
  | { readonly status: 'busy'; readonly expiresAtMs: number };

export type GatherCompleteResult =
  | { readonly status: 'completed'; readonly nextEpoch: number }
  | { readonly status: 'lock_lost' };

export interface GatherNodeState {
  readonly depletedUntilMs: number;
  readonly epoch: number;
  readonly lockAccountId: string | null;
  readonly lockCharacterId: string | null;
  readonly lockExpiresAtMs: number;
}

export interface GatherPlan {
  readonly rarity: RarityTier;
  readonly toolTier: ToolTier | null;
  readonly staminaCost: number;
  readonly durationMs: number;
  readonly quantity: number;
  readonly quality: number;
  readonly xpGain: number;
}

export function gatherError(code: GatherErrorCode): GatherError {
  return { code, message: GATHER_ERROR_MESSAGES[code] };
}

export function gatherNodeKey(nodeId: string): string {
  return `gather:node:${nodeId}`;
}

/** Converte os primeiros 32 bits de um digest hexadecimal em float uniforme `[0, 1)`. */
export function hexDigestToUnit(hexDigest: string): number {
  const value = Number.parseInt(hexDigest.slice(0, 8), 16);
  return Number.isFinite(value) ? value / UINT32_SCALE : 0;
}

/** Roll determinístico HMAC-SHA256 salgado por segredo do servidor (`nodeId:epoch`). */
export function hmacGatherRollUnit(
  secret: string,
  nodeId: string,
  epoch: number,
  salt = 'rarity',
): number {
  const digest = createHmac('sha256', secret)
    .update(`gather-${salt}-v1:${nodeId}:${epoch}`)
    .digest('hex');
  return hexDigestToUnit(digest);
}

export function resolveBestToolTier(
  entries: readonly InventoryEntry[],
  kind: GatherNodeKind,
): ToolTier | null {
  const allowed = MATCHING_TOOLS[kind];
  let bestTier: ToolTier | null = null;
  let bestRank = -1;
  for (const entry of entries) {
    const def = getItemDef(entry.itemKey);
    if (!def?.toolKind || !def.toolTier || !allowed.includes(def.toolKind))
      continue;
    const rank = toolTierRank(def);
    if (rank > bestRank) {
      bestRank = rank;
      bestTier = def.toolTier;
    }
  }
  return bestTier;
}

export function buildGatherPlan(input: {
  readonly node: GatherNodeDef;
  readonly skillRank: number;
  readonly entries: readonly InventoryEntry[];
  readonly epoch: number;
  readonly rollUnit: (nodeId: string, epoch: number, salt?: string) => number;
}): GatherPlan {
  const { node, skillRank, entries, epoch, rollUnit } = input;
  const chances = rarityChances({
    danger: 0,
    oldGrowth: 0,
    affinity: node.affinity,
  });
  const rarity = pickRarityTier(
    chances,
    rollUnit(node.nodeId, epoch, 'rarity'),
  );
  const rarityRank = gatherRarityRank(rarity);
  const recommendedRank = GATHER_RECOMMENDED_RANKS[rarity];
  const toolTier = resolveBestToolTier(entries, node.kind);
  const toolBonus = toolTier
    ? Math.max(0, TOOL_TIERS.indexOf(toolTier) * TOOL_BONUS_PER_TIER)
    : 0;
  return {
    rarity,
    toolTier,
    staminaCost: Math.ceil(gatherStaminaCost(node.baseStamina, rarityRank)),
    durationMs: Math.round(
      gatherDurationSec(node.baseSec, skillRank, recommendedRank) *
        MS_PER_SECOND,
    ),
    quantity: gatherQuantity(node.baseQuantity, skillRank),
    quality: materialQuality({
      tier: rarity,
      roll: rollUnit(node.nodeId, epoch, 'quality'),
      skillRank,
      toolBonus,
    }),
    xpGain: gatherXpGain(rarityRank, skillRank, recommendedRank),
  };
}

export function validateGatherPlan(
  node: GatherNodeDef,
  staminaCurrent: number,
  entries: readonly InventoryEntry[],
  plan: GatherPlan,
): GatherErrorCode | null {
  if (!canToolGatherTier(plan.toolTier, plan.rarity)) return 'tool_required';
  if (staminaCurrent < plan.staminaCost) return 'insufficient_stamina';
  const check = addItemToInventory(
    entries,
    { itemKey: node.itemId, quantity: plan.quantity, quality: plan.quality },
    INVENTORY_RULES.BACKPACK_SLOTS,
  );
  return check.status !== 'ok' || check.overflow > 0 ? 'inventory_full' : null;
}

/**
 * Estado distribuído de pontos de coleta no Redis (locks atômicos via Lua)
 * e sorteio determinístico salgado por segredo do servidor (HKDF via CryptoService).
 */
@Injectable()
export class GatheringNodeStore {
  constructor(
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
  ) {}

  async claim(input: {
    readonly nodeId: string;
    readonly accountId: string;
    readonly characterId: string;
    readonly nowMs: number;
    readonly durationMs: number;
  }): Promise<GatherClaimResult> {
    const lockMs = Math.max(0, input.durationMs) + GATHER_RULES.LOCK_GRACE_MS;
    const lockExpiresAtMs = input.nowMs + lockMs;
    const lockTtlSec = Math.max(1, Math.ceil(lockMs / MS_PER_SECOND));
    const raw = await this.redis.evalScript(
      'gather_claim_node',
      CLAIM_GATHER_NODE_LUA_SCRIPT,
      [gatherNodeKey(input.nodeId)],
      [
        input.accountId,
        input.characterId,
        String(input.nowMs),
        String(lockExpiresAtMs),
        String(lockTtlSec),
      ],
    );
    if (!Array.isArray(raw))
      return { status: 'busy', expiresAtMs: lockExpiresAtMs };
    if (raw[0] === 'depleted')
      return { status: 'depleted', respawnAtMs: Number(raw[1] ?? 0) };
    if (raw[0] === 'busy')
      return { status: 'busy', expiresAtMs: Number(raw[1] ?? 0) };
    return { status: 'claimed', epoch: Math.max(0, Number(raw[1] ?? 0)) };
  }

  async complete(input: {
    readonly nodeId: string;
    readonly accountId: string;
    readonly characterId: string;
    readonly nowMs: number;
    readonly respawnAtMs: number;
  }): Promise<GatherCompleteResult> {
    const respawnTtlSec = Math.ceil(
      Math.max(0, input.respawnAtMs - input.nowMs) / MS_PER_SECOND,
    );
    const stateTtlSec = Math.max(
      MIN_STATE_TTL_SEC,
      respawnTtlSec + STATE_TTL_GRACE_SEC,
    );
    const raw = await this.redis.evalScript(
      'gather_complete_node',
      COMPLETE_GATHER_NODE_LUA_SCRIPT,
      [gatherNodeKey(input.nodeId)],
      [
        input.accountId,
        input.characterId,
        String(input.nowMs),
        String(input.respawnAtMs),
        String(stateTtlSec),
      ],
    );
    if (!Array.isArray(raw) || raw[0] !== 'completed')
      return { status: 'lock_lost' };
    return { status: 'completed', nextEpoch: Math.max(0, Number(raw[1] ?? 0)) };
  }

  async release(input: {
    readonly nodeId: string;
    readonly accountId: string;
    readonly characterId: string;
  }): Promise<boolean> {
    const removed = await this.redis.evalScript(
      'gather_release_node',
      RELEASE_GATHER_NODE_LUA_SCRIPT,
      [gatherNodeKey(input.nodeId)],
      [input.accountId, input.characterId],
    );
    return Number(removed) > 0;
  }

  async getNodeState(nodeId: string): Promise<GatherNodeState> {
    const raw = await this.redis.getJson<Partial<GatherNodeState>>(
      gatherNodeKey(nodeId),
    );
    return {
      depletedUntilMs: Number(raw?.depletedUntilMs ?? 0),
      epoch: Number(raw?.epoch ?? 0),
      lockAccountId:
        typeof raw?.lockAccountId === 'string' ? raw.lockAccountId : null,
      lockCharacterId:
        typeof raw?.lockCharacterId === 'string' ? raw.lockCharacterId : null,
      lockExpiresAtMs: Number(raw?.lockExpiresAtMs ?? 0),
    };
  }

  /** Roll determinístico em `[0, 1)` derivado da chave HMAC do servidor. */
  rollUnit(nodeId: string, epoch: number, salt = 'rarity'): number {
    const purpose =
      salt === 'rarity' ? RARITY_HMAC_PURPOSE : `gather-${salt}-v1`;
    return hexDigestToUnit(
      this.crypto.hmacSha256Hex(purpose, `${nodeId}:${epoch}`),
    );
  }
}
