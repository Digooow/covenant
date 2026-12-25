import * as z from 'zod';
import { CRAFT_RULES } from '../domain/crafting-rules';
import { QUALITY_LIMITS } from '../domain/item-rarity';

/** Eventos da criação no namespace `/ws/world-sync` (criacao-e-receitas.md §6). */
export const CRAFT_SOCKET_EVENTS = {
  START: 'craft:start',
  STARTED: 'craft:started',
  COLLECT: 'craft:collect',
  DONE: 'craft:done',
  CANCEL: 'craft:cancel',
  CANCELLED: 'craft:cancelled',
  ERROR: 'craft:error',
} as const;

export const CRAFT_ERROR_CODES = [
  'unknown_recipe',
  'character_not_found',
  'not_in_world',
  'too_far',
  'missing_materials',
  'inventory_full',
  'busy',
  'nothing_pending',
  'not_ready',
  'conflict',
  'invalid_request',
  'rate_limited',
  'unauthenticated',
  'unavailable',
] as const;
export type CraftErrorCode = (typeof CRAFT_ERROR_CODES)[number];

const RecipeIdSchema = z.string().min(1).max(48);

export const CraftStartRequestSchema = z.strictObject({
  characterId: z.uuid(),
  recipeId: RecipeIdSchema,
  times: z.number().int().min(1).max(CRAFT_RULES.MAX_QUEUE),
});
export type CraftStartRequest = z.infer<typeof CraftStartRequestSchema>;

export const CraftCharacterRequestSchema = z.strictObject({
  characterId: z.uuid(),
});
export type CraftCharacterRequest = z.infer<typeof CraftCharacterRequestSchema>;

export const CraftPendingStateSchema = z.strictObject({
  characterId: z.uuid(),
  recipeId: RecipeIdSchema,
  times: z.number().int().min(1).max(CRAFT_RULES.MAX_QUEUE),
  startedAtMs: z.number().int().nonnegative(),
  endsAtMs: z.number().int().nonnegative(),
});
export type CraftPendingState = z.infer<typeof CraftPendingStateSchema>;

export const CraftStartedSchema = z.strictObject({
  recipeId: RecipeIdSchema,
  times: z.number().int().positive(),
  startedAtMs: z.number().int().nonnegative(),
  endsAtMs: z.number().int().nonnegative(),
});
export type CraftStarted = z.infer<typeof CraftStartedSchema>;

export const CraftOutputSchema = z.strictObject({
  itemKey: z.string().min(1).max(48),
  quantity: z.number().int().positive(),
  quality: z.number().int().min(QUALITY_LIMITS.MIN).max(QUALITY_LIMITS.MAX),
  masterwork: z.boolean(),
});

export const CraftSkillGainSchema = z.strictObject({
  skillId: z.string().min(1).max(48),
  rank: z.number().int().nonnegative(),
  xp: z.number().int().nonnegative(),
  ranksGained: z.number().int().nonnegative(),
});

export const CraftDoneSchema = z.strictObject({
  recipeId: RecipeIdSchema,
  outputs: z.array(CraftOutputSchema),
  skillGains: z.array(CraftSkillGainSchema),
  inventoryVersion: z.number().int().nonnegative(),
});
export type CraftDone = z.infer<typeof CraftDoneSchema>;

export const CraftErrorSchema = z.strictObject({
  code: z.enum(CRAFT_ERROR_CODES),
  message: z.string().min(1),
});
export type CraftError = z.infer<typeof CraftErrorSchema>;
