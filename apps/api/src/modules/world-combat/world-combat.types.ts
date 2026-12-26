import type {
  CharacterAttributes,
  CombatCreatureStateEvent,
  CombatCreatureStatus,
  CombatDownedEvent,
  CombatHitEvent,
  CombatPlayerState,
  CombatRespawnedEvent,
  CombatSyncErrorCode,
  CombatSyncErrorEvent,
  CombatTelegraphEvent,
  CombatVitalsEvent,
  WorldCreatureSpec,
  WorldMapId,
  WorldMapLayout,
  WorldVector3,
} from '@covenant/shared';

export const COMBAT_ERROR_MESSAGES: Readonly<
  Record<CombatSyncErrorCode, string>
> = {
  invalid_request: 'Intenção de combate inválida.',
  unauthenticated: 'Entre na conta antes de entrar em combate.',
  rate_limited: 'Muitas ações de combate em sequência. Aguarde um instante.',
  not_in_world: 'Entre no mundo antes de lutar.',
  unknown_target: 'Alvo desconhecido.',
  wrong_region: 'O alvo pertence a outra região.',
  out_of_range: 'Alvo fora do alcance ou arco de ataque.',
  cooldown: 'Aguarde a recarga do golpe.',
  insufficient_stamina: 'Fôlego insuficiente para esta ação.',
  downed: 'Você está caído e não pode agir.',
  free_flight: 'Ações de combate indisponíveis em voo livre.',
  safe_zone: 'A praça é uma zona segura.',
  unavailable: 'Combate indisponível no momento.',
};

export function combatSyncError(
  code: CombatSyncErrorCode,
): CombatSyncErrorEvent {
  return { code, message: COMBAT_ERROR_MESSAGES[code] };
}

export interface CombatPlayerSkillEntry {
  readonly skillId: string;
  rank: number;
  xp: number;
}

export interface CombatPlayerRuntime {
  readonly accountId: string;
  socketId: string;
  readonly characterId: string;
  mapId: WorldMapId;
  regionKey: string;
  position: WorldVector3;
  yawRad: number;
  freeFlight: boolean;
  readonly attributes: CharacterAttributes;
  readonly weaponPower: number;
  readonly armorDefense: number;
  readonly skills: Map<string, CombatPlayerSkillEntry>;
  hpCurrent: number;
  readonly hpMax: number;
  staminaCurrent: number;
  readonly staminaMax: number;
  state: CombatPlayerState;
  guarding: boolean;
  lastCombatAtMs: number;
  lastAttackAtMs: number;
  dodgeStartedAtMs: number | null;
  lastStaminaSpendMs: number;
  downedUntilMs: number | null;
  disconnectedAtMs: number | null;
  dirtyVitals: boolean;
  lastSkillId: string;
}

export interface CombatCreatureRuntime {
  readonly creatureId: string;
  readonly spec: WorldCreatureSpec;
  readonly mapId: WorldMapId;
  readonly regionKey: string;
  readonly homePosition: WorldVector3;
  position: WorldVector3;
  yawRad: number;
  hp: number;
  status: CombatCreatureStatus;
  targetAccountId: string | null;
  lastAttackAtMs: number;
  telegraphStartedAtMs: number | null;
  telegraphLandsAtMs: number | null;
  telegraphTargetAccountId: string | null;
  telegraphTargetPosition: WorldVector3 | null;
  respawnAtMs: number | null;
  readonly contributors: Map<string, number>;
}

export interface CombatRegionRuntime {
  readonly regionKey: string;
  readonly mapId: WorldMapId;
  readonly layout: WorldMapLayout;
  readonly creatures: Map<string, CombatCreatureRuntime>;
  leaseRenewedAtMs: number;
}

export interface CombatEventEmitter {
  toRegion(
    mapId: WorldMapId,
    regionKey: string,
    event: string,
    payload:
      | CombatCreatureStateEvent
      | CombatTelegraphEvent
      | CombatHitEvent
      | CombatDownedEvent
      | CombatRespawnedEvent,
  ): void;
  toPlayer(
    socketId: string,
    event: string,
    payload: CombatVitalsEvent | CombatSyncErrorEvent | CombatRespawnedEvent,
  ): void;
}

export interface RegisterCombatPlayerInput {
  readonly accountId: string;
  readonly socketId: string;
  readonly characterId: string;
  readonly mapId: WorldMapId;
  readonly position: WorldVector3;
  readonly yawRad?: number;
  readonly freeFlight?: boolean;
  readonly attributes: CharacterAttributes;
  readonly weaponPower?: number;
  readonly armorDefense?: number;
  readonly skills?: ReadonlyArray<{
    readonly skillId: string;
    readonly rank: number;
    readonly xp: number;
  }>;
  readonly hpCurrent: number;
  readonly hpMax: number;
  readonly staminaCurrent: number;
  readonly staminaMax: number;
  readonly nowMs?: number;
}

export interface CombatActionResult {
  readonly ok: boolean;
  readonly error?: CombatSyncErrorEvent;
}
