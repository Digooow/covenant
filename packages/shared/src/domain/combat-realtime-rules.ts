import type { WorldVector3 } from '../schemas/world-sync.schemas';
import type { PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrapPosition, wrappedPlanarDelta } from './world-map-layout';
import { isInsidePlaza, sampleTerrainHeight, worldSpawnPosition } from './world-terrain-field';

/**
 * Constantes compartilhadas de stamina (mesmos valores do `CHIBI_STAMINA` do cliente).
 * Única fonte de verdade entre simulação do servidor e locomoção local.
 */
export const SHARED_STAMINA_RULES = {
  SPRINT_DRAIN_PER_SEC: 20,
  DASH_COST: 12,
  REGEN_PER_SEC: 15,
  REGEN_DELAY_SEC: 0.8,
  RESUME_FRACTION: 0.2,
} as const;

export const COMBAT_REALTIME = {
  SIMULATION_HZ: 10,
  TELEGRAPH_MS: 500,
  DODGE_IFRAME_MS: 300,
  MELEE_RANGE_M: 2.2,
  MELEE_TOLERANCE_M: 0.6,
  MELEE_ARC_DEG: 100,
  COMBAT_TIMEOUT_MS: 6_000,
  DOWNED_DURATION_MS: 3_000,
  RESPAWN_HP_RATIO: 0.5,
  CREATURE_AGGRO_M: 12,
  CREATURE_LEASH_M: 30,
  CREATURE_RESPAWN_MS: 60_000,
  DISCONNECT_LINGER_MS: 10_000,
  MAX_INTENTS_PER_SEC: 10,
  CAMP_MIN_RADIUS_M: 300,
  CAMP_MAX_RADIUS_M: 800,
  CAMP_CREATURE_COUNT: 3,
  ATTACK_STAMINA_COST: 8,
  GUARD_STAMINA_DRAIN_PER_SEC: 6,
  DODGE_STAMINA_COST: SHARED_STAMINA_RULES.DASH_COST,
  STAMINA_REGEN_PER_SEC: SHARED_STAMINA_RULES.REGEN_PER_SEC,
  STAMINA_REGEN_DELAY_MS: Math.round(SHARED_STAMINA_RULES.REGEN_DELAY_SEC * 1_000),
  BASE_ATTACK_COOLDOWN_MS: 800,
  MIN_ATTACK_COOLDOWN_MS: 450,
  CRIT_MULTIPLIER: 1.5,
  MAX_CRIT_CHANCE: 0.25,
  UNARMED_WEAPON_POWER: 4,
  STARTER_WEAPON_POWER: 10,
  SEPARATION_MIN_M: 0.8,
  DANGER_SCALE_FACTOR: 0.5,
} as const;

export const WORLD_COMBAT_REGION_SIZE_M = 256;
export const WORLD_COMBAT_DEFAULT_SKILL_ID = 'swords';
export const WORLD_COMBAT_GUARD_SKILL_ID = 'shields';

export const WORLD_CREATURE_IDS = ['saqueador_bruma', 'arqueira_pantano'] as const;
export type WorldCreatureArchetypeId = (typeof WORLD_CREATURE_IDS)[number];
export type WorldCreatureRole = 'melee' | 'ranged';

export interface WorldCreatureSpec {
  readonly id: WorldCreatureArchetypeId;
  readonly name: string;
  readonly role: WorldCreatureRole;
  readonly maxHp: number;
  readonly power: number;
  readonly defense: number;
  readonly rangeM: number;
  readonly cooldownMs: number;
  readonly speedMps: number;
  readonly preferredDistM: number;
  readonly projectileSpeedMps: number;
  readonly xpReward: number;
}

export const WORLD_CREATURE_CATALOG: Readonly<Record<WorldCreatureArchetypeId, WorldCreatureSpec>> =
  {
    saqueador_bruma: {
      id: 'saqueador_bruma',
      name: 'Saqueador da Bruma',
      role: 'melee',
      maxHp: 60,
      power: 14,
      defense: 3,
      rangeM: 2,
      cooldownMs: 1_600,
      speedMps: 4.5,
      preferredDistM: 1.5,
      projectileSpeedMps: 0,
      xpReward: 28,
    },
    arqueira_pantano: {
      id: 'arqueira_pantano',
      name: 'Arqueira do Pântano',
      role: 'ranged',
      maxHp: 40,
      power: 11,
      defense: 1,
      rangeM: 14,
      cooldownMs: 2_200,
      speedMps: 4,
      preferredDistM: 8,
      projectileSpeedMps: 18,
      xpReward: 24,
    },
  };

export function getWorldCreatureSpec(id: WorldCreatureArchetypeId): WorldCreatureSpec {
  return WORLD_CREATURE_CATALOG[id];
}

export function computeMeleePower(weaponPower: number, physique: number): number {
  const safeWeapon = Math.max(0, Number.isFinite(weaponPower) ? weaponPower : 0);
  const safePhysique = Math.max(0, Number.isFinite(physique) ? physique : 0);
  return safeWeapon + Math.floor(1.5 * safePhysique);
}

export function computeCombatDefense(armorDefense: number, physique: number): number {
  const safeArmor = Math.max(0, Number.isFinite(armorDefense) ? armorDefense : 0);
  const safePhysique = Math.max(0, Number.isFinite(physique) ? physique : 0);
  return safeArmor + Math.floor(0.5 * safePhysique);
}

export function computeAttackCooldownMs(dexterity: number): number {
  const safeDex = Number.isFinite(dexterity) ? dexterity : 5;
  const raw = Math.round(COMBAT_REALTIME.BASE_ATTACK_COOLDOWN_MS * (1 - 0.015 * (safeDex - 5)));
  return Math.max(COMBAT_REALTIME.MIN_ATTACK_COOLDOWN_MS, raw);
}

export function computeCritChance(perception: number): number {
  const safePer = Number.isFinite(perception) ? perception : 0;
  return Math.min(COMBAT_REALTIME.MAX_CRIT_CHANCE, Math.max(0, 0.005 * safePer));
}

export interface RealtimeDamageInput {
  readonly power: number;
  readonly defense: number;
  readonly isCrit: boolean;
  readonly guarded: boolean;
}

export function computeRealtimeDamage(input: RealtimeDamageInput): number {
  const mult = input.isCrit ? COMBAT_REALTIME.CRIT_MULTIPLIER : 1;
  const raw = Math.max(1, Math.floor((input.power - input.defense) * mult));
  return input.guarded ? Math.max(1, Math.ceil(raw / 2)) : raw;
}

export interface MeleeArcQuery {
  readonly layout: WorldMapLayout;
  readonly origin: PlanarPoint;
  readonly yawRad: number;
  readonly target: PlanarPoint;
  readonly rangeM?: number;
  readonly arcDeg?: number;
}

const DEG_TO_RAD = Math.PI / 180;
const MIN_PLANAR_EPS = 1e-6;
const DOT_EPS = 1e-9;

export function isTargetInMeleeArc(query: MeleeArcQuery): boolean {
  const rangeM = query.rangeM ?? COMBAT_REALTIME.MELEE_RANGE_M;
  const arcDeg = query.arcDeg ?? COMBAT_REALTIME.MELEE_ARC_DEG;
  const delta = wrappedPlanarDelta(query.layout, query.origin, query.target);
  const dist = Math.hypot(delta.x, delta.z);
  if (dist > rangeM + COMBAT_REALTIME.MELEE_TOLERANCE_M) {
    return false;
  }
  if (dist <= MIN_PLANAR_EPS) {
    return true;
  }
  const forwardX = Math.sin(query.yawRad);
  const forwardZ = Math.cos(query.yawRad);
  const dot = (delta.x * forwardX + delta.z * forwardZ) / dist;
  const halfArcRad = (arcDeg * DEG_TO_RAD) / 2;
  return dot >= Math.cos(halfArcRad) - DOT_EPS;
}

export function isDodgeInvulnerable(dodgeStartedAtMs: number | null, nowMs: number): boolean {
  if (dodgeStartedAtMs === null || !Number.isFinite(dodgeStartedAtMs)) {
    return false;
  }
  const elapsed = nowMs - dodgeStartedAtMs;
  return elapsed >= 0 && elapsed < COMBAT_REALTIME.DODGE_IFRAME_MS;
}

export function scaleCreatureForRegion(
  spec: WorldCreatureSpec,
  dangerLevel: number,
): WorldCreatureSpec {
  const safeDanger = Math.max(0, Number.isFinite(dangerLevel) ? dangerLevel : 0);
  const scale = 1 + COMBAT_REALTIME.DANGER_SCALE_FACTOR * safeDanger;
  return {
    ...spec,
    maxHp: Math.max(1, Math.round(spec.maxHp * scale)),
    power: Math.max(1, Math.round(spec.power * scale)),
  };
}

export interface CombatRegionCoords {
  readonly regionX: number;
  readonly regionZ: number;
}

export function combatRegionCoords(layout: WorldMapLayout, point: PlanarPoint): CombatRegionCoords {
  const delta = wrappedPlanarDelta(layout, worldSpawnPosition(layout), point);
  return {
    regionX: Math.floor(delta.x / WORLD_COMBAT_REGION_SIZE_M),
    regionZ: Math.floor(delta.z / WORLD_COMBAT_REGION_SIZE_M),
  };
}

export function combatRegionKey(regionX: number, regionZ: number): string {
  return `${Math.trunc(regionX)}:${Math.trunc(regionZ)}`;
}

export interface WorldCampCreatureSpawn {
  readonly creatureId: string;
  readonly archetypeId: WorldCreatureArchetypeId;
  readonly homePosition: WorldVector3;
}

export interface WorldCreatureCamp {
  readonly campId: string;
  readonly regionKey: string;
  readonly center: WorldVector3;
  readonly creatures: readonly WorldCampCreatureSpawn[];
}

const UINT32_SCALE = 4_294_967_296;
const TAU = Math.PI * 2;
const CAMP_SPREAD_M = 2.6;
const CAMP_ARCHETYPES: readonly WorldCreatureArchetypeId[] = [
  'saqueador_bruma',
  'saqueador_bruma',
  'arqueira_pantano',
];

function hashSeed(a: number, b: number, c: number, salt: number): number {
  let h = Math.imul(Math.trunc(a * 1_000), 0x27d4eb2d);
  h = Math.imul(h ^ Math.trunc(b), 0x165667b1);
  h = Math.imul(h ^ Math.trunc(c), 0x9e3779b1);
  h = Math.imul(h ^ Math.trunc(salt), 0x85ebca6b);
  h ^= h >>> 15;
  return (h >>> 0) / UINT32_SCALE;
}

/**
 * Gera acampamentos determinísticos para uma região no anel de 300–800 m da praça,
 * sempre fora de `isInsidePlaza` e com `CAMP_CREATURE_COUNT` (3) criaturas por acampamento.
 */
export function deterministicCampsForRegion(
  layout: WorldMapLayout,
  regionX: number,
  regionZ: number,
): readonly WorldCreatureCamp[] {
  const rx = Math.trunc(regionX);
  const rz = Math.trunc(regionZ);
  const spawn = worldSpawnPosition(layout);
  const regionKey = combatRegionKey(rx, rz);
  const minR = Math.max(COMBAT_REALTIME.CAMP_MIN_RADIUS_M, layout.plazaRadiusM + CAMP_SPREAD_M + 4);
  const maxR = Math.max(minR + 1, COMBAT_REALTIME.CAMP_MAX_RADIUS_M);

  const angle = hashSeed(layout.terrainSeed, rx, rz, 1) * TAU;
  const radius = minR + hashSeed(layout.terrainSeed, rx, rz, 2) * (maxR - minR);
  const centerX = spawn.x + Math.cos(angle) * radius;
  const centerZ = spawn.z + Math.sin(angle) * radius;
  const centerWrapped = wrapPosition(layout, { x: centerX, y: 0, z: centerZ });
  if (isInsidePlaza(layout, centerWrapped)) {
    return [];
  }
  const center: WorldVector3 = {
    x: centerWrapped.x,
    y: sampleTerrainHeight(layout, centerWrapped.x, centerWrapped.z),
    z: centerWrapped.z,
  };

  const creatures: WorldCampCreatureSpawn[] = Array.from(
    { length: COMBAT_REALTIME.CAMP_CREATURE_COUNT },
    (_, index) => {
      const memberAngle = angle + (TAU * index) / COMBAT_REALTIME.CAMP_CREATURE_COUNT;
      const wrapped = wrapPosition(layout, {
        x: center.x + Math.cos(memberAngle) * CAMP_SPREAD_M,
        y: 0,
        z: center.z + Math.sin(memberAngle) * CAMP_SPREAD_M,
      });
      const archetypeId = CAMP_ARCHETYPES[index % CAMP_ARCHETYPES.length] ?? 'saqueador_bruma';
      return {
        creatureId: `mob:${rx}:${rz}:0:${index}`,
        archetypeId,
        homePosition: {
          x: wrapped.x,
          y: sampleTerrainHeight(layout, wrapped.x, wrapped.z),
          z: wrapped.z,
        },
      };
    },
  );

  return [
    {
      campId: `camp:${rx}:${rz}:0`,
      regionKey,
      center,
      creatures,
    },
  ];
}
