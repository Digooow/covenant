import * as z from 'zod';
import { WORLD_CREATURE_IDS } from '../domain/combat-realtime-rules';
import { WorldMapIdSchema, WorldVector3Schema } from './world-sync.schemas';

/** Eventos de combate em tempo real no namespace `/ws/world-sync` (`MEL-43`). */
export const COMBAT_SOCKET_EVENTS = {
  ATTACK: 'combat:attack',
  GUARD: 'combat:guard',
  DODGE: 'combat:dodge',
  CREATURE_STATE: 'combat:creature-state',
  TELEGRAPH: 'combat:telegraph',
  HIT: 'combat:hit',
  VITALS: 'combat:vitals',
  DOWNED: 'combat:downed',
  RESPAWNED: 'combat:respawned',
  SYNC_ERROR: 'combat:sync-error',
} as const;

export const COMBAT_SYNC_ERROR_CODES = [
  'invalid_request',
  'unauthenticated',
  'rate_limited',
  'not_in_world',
  'unknown_target',
  'wrong_region',
  'out_of_range',
  'cooldown',
  'insufficient_stamina',
  'downed',
  'free_flight',
  'safe_zone',
  'unavailable',
] as const;
export type CombatSyncErrorCode = (typeof COMBAT_SYNC_ERROR_CODES)[number];

export const CombatTargetIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9:_-]+$/);

export const CombatRegionKeySchema = z.string().regex(/^-?\d{1,6}:-?\d{1,6}$/);

export const CombatCreatureArchetypeIdSchema = z.enum(WORLD_CREATURE_IDS);

export const CombatCreatureStatusSchema = z.enum([
  'idle',
  'chase',
  'telegraph',
  'recover',
  'leash',
  'dead',
]);
export type CombatCreatureStatus = z.infer<typeof CombatCreatureStatusSchema>;

export const CombatPlayerStateSchema = z.enum(['free', 'combat', 'downed']);
export type CombatPlayerState = z.infer<typeof CombatPlayerStateSchema>;

const yawRadSchema = z
  .number()
  .min(-2 * Math.PI)
  .max(2 * Math.PI);
const unitAxisSchema = z.number().min(-1).max(1);

export const CombatAttackIntentSchema = z.strictObject({
  targetId: CombatTargetIdSchema,
  yawRad: yawRadSchema.optional(),
});
export type CombatAttackIntent = z.infer<typeof CombatAttackIntentSchema>;

export const CombatGuardIntentSchema = z.strictObject({
  active: z.boolean(),
});
export type CombatGuardIntent = z.infer<typeof CombatGuardIntentSchema>;

export const CombatDodgeIntentSchema = z.strictObject({
  dirX: unitAxisSchema,
  dirZ: unitAxisSchema,
});
export type CombatDodgeIntent = z.infer<typeof CombatDodgeIntentSchema>;

export const CombatCreatureStateSchema = z.strictObject({
  creatureId: CombatTargetIdSchema,
  archetypeId: CombatCreatureArchetypeIdSchema,
  regionKey: CombatRegionKeySchema,
  mapId: WorldMapIdSchema,
  status: CombatCreatureStatusSchema,
  hp: z.number().int().min(0),
  maxHp: z.number().int().positive(),
  position: WorldVector3Schema,
  yawRad: yawRadSchema,
  serverTimeMs: z.number().nonnegative(),
});
export type CombatCreatureStateEvent = z.infer<typeof CombatCreatureStateSchema>;

export const CombatTelegraphEventSchema = z.strictObject({
  creatureId: CombatTargetIdSchema,
  archetypeId: CombatCreatureArchetypeIdSchema,
  targetAccountId: z.uuid(),
  regionKey: CombatRegionKeySchema,
  position: WorldVector3Schema,
  targetPosition: WorldVector3Schema,
  radiusM: z.number().positive(),
  startsAtMs: z.number().nonnegative(),
  landsAtMs: z.number().nonnegative(),
  durationMs: z.number().int().positive(),
  kind: z.enum(['melee', 'ranged']),
});
export type CombatTelegraphEvent = z.infer<typeof CombatTelegraphEventSchema>;

export const CombatHitEventSchema = z.strictObject({
  attackerId: z.string().min(1).max(64),
  attackerKind: z.enum(['player', 'creature']),
  targetId: z.string().min(1).max(64),
  targetKind: z.enum(['player', 'creature']),
  damage: z.number().int().min(1),
  isCrit: z.boolean(),
  guarded: z.boolean(),
  hpAfter: z.number().int().min(0),
  targetDefeated: z.boolean(),
  serverTimeMs: z.number().nonnegative(),
});
export type CombatHitEvent = z.infer<typeof CombatHitEventSchema>;

export const CombatVitalsEventSchema = z.strictObject({
  hpCurrent: z.number().int().min(0),
  hpMax: z.number().int().positive(),
  staminaCurrent: z.number().min(0),
  staminaMax: z.number().positive(),
  state: CombatPlayerStateSchema,
  guarding: z.boolean(),
  dodgeActive: z.boolean(),
  serverTimeMs: z.number().nonnegative(),
});
export type CombatVitalsEvent = z.infer<typeof CombatVitalsEventSchema>;

export const CombatDownedEventSchema = z.strictObject({
  accountId: z.uuid(),
  respawnAtMs: z.number().nonnegative(),
  durationMs: z.number().int().positive(),
  serverTimeMs: z.number().nonnegative(),
});
export type CombatDownedEvent = z.infer<typeof CombatDownedEventSchema>;

export const CombatRespawnedEventSchema = z.strictObject({
  accountId: z.uuid(),
  mapId: WorldMapIdSchema,
  position: WorldVector3Schema,
  hpCurrent: z.number().int().positive(),
  hpMax: z.number().int().positive(),
  serverTimeMs: z.number().nonnegative(),
});
export type CombatRespawnedEvent = z.infer<typeof CombatRespawnedEventSchema>;

export const CombatSyncErrorSchema = z.strictObject({
  code: z.enum(COMBAT_SYNC_ERROR_CODES),
  message: z.string().min(1).max(160),
});
export type CombatSyncErrorEvent = z.infer<typeof CombatSyncErrorSchema>;
