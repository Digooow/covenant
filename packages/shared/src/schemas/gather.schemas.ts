import * as z from 'zod';
import { QUALITY_LIMITS, RARITY_TIERS } from '../domain/item-rarity';

/** Eventos de coleta no namespace `/ws/world-sync` (lifeskills-e-coleta.md). */
export const GATHER_SOCKET_EVENTS = {
  START: 'gather:start',
  CANCEL: 'gather:cancel',
  PROGRESS: 'gather:progress',
  DONE: 'gather:done',
  CANCELLED: 'gather:cancelled',
  RESOURCE_STATE: 'resource:state',
  ERROR: 'gather:error',
} as const;

export const GATHER_ERROR_CODES = [
  'invalid_request',
  'unauthenticated',
  'rate_limited',
  'not_in_world',
  'character_not_found',
  'unknown_node',
  'too_far',
  'depleted',
  'busy',
  'tool_required',
  'insufficient_stamina',
  'inventory_full',
  'not_found',
  'conflict',
  'unavailable',
] as const;
export type GatherErrorCode = (typeof GATHER_ERROR_CODES)[number];

export const GatherNodeIdSchema = z.string().regex(/^g:-?\d{1,6}:-?\d{1,6}:\d{1,2}$/);

export const GatherStartIntentSchema = z.strictObject({
  characterId: z.uuid(),
  nodeId: GatherNodeIdSchema,
});
export type GatherStartIntent = z.infer<typeof GatherStartIntentSchema>;

export const GatherCancelIntentSchema = z.strictObject({
  characterId: z.uuid(),
  nodeId: GatherNodeIdSchema,
});
export type GatherCancelIntent = z.infer<typeof GatherCancelIntentSchema>;

export const GatherProgressEventSchema = z.strictObject({
  nodeId: GatherNodeIdSchema,
  itemId: z.string().min(1).max(48),
  rarity: z.enum(RARITY_TIERS),
  startedAtMs: z.number().int().nonnegative(),
  endsAtMs: z.number().int().nonnegative(),
  durationMs: z.number().int().positive(),
  staminaCost: z.number().int().nonnegative(),
});
export type GatherProgressEvent = z.infer<typeof GatherProgressEventSchema>;

export const GatherSkillGainSchema = z.strictObject({
  skillId: z.string().min(1).max(48),
  label: z.string().min(1).max(80),
  xpAdded: z.number().int().nonnegative(),
  ranksGained: z.number().int().nonnegative(),
  newRank: z.number().int().nonnegative(),
});
export type GatherSkillGain = z.infer<typeof GatherSkillGainSchema>;

export const GatherDoneEventSchema = z.strictObject({
  nodeId: GatherNodeIdSchema,
  itemId: z.string().min(1).max(48),
  quantity: z.number().int().positive(),
  quality: z.number().int().min(QUALITY_LIMITS.MIN).max(QUALITY_LIMITS.MAX),
  rarity: z.enum(RARITY_TIERS),
  respawnAtMs: z.number().int().nonnegative(),
  skillGains: z.array(GatherSkillGainSchema),
  inventoryVersion: z.number().int().nonnegative(),
});
export type GatherDoneEvent = z.infer<typeof GatherDoneEventSchema>;

export const GatherCancelledEventSchema = z.strictObject({
  nodeId: GatherNodeIdSchema,
  cancelled: z.boolean(),
});
export type GatherCancelledEvent = z.infer<typeof GatherCancelledEventSchema>;

export const ResourceStateEventSchema = z.strictObject({
  nodeId: GatherNodeIdSchema,
  regionKey: z.string().min(1).max(32),
  available: z.boolean(),
  respawnAtMs: z.number().int().nonnegative().nullable(),
});
export type ResourceStateEvent = z.infer<typeof ResourceStateEventSchema>;

export const GatherErrorSchema = z.strictObject({
  code: z.enum(GATHER_ERROR_CODES),
  message: z.string().min(1),
});
export type GatherError = z.infer<typeof GatherErrorSchema>;
