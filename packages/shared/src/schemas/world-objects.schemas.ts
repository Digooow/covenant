import * as z from 'zod';
import { FIXED_REGION, WORLD_OBJECT_KINDS } from '../domain/world-region-objects';
import { WorldMapIdSchema } from './world-sync.schemas';

/** Eventos dos objetos fixos do mundo no namespace `/ws/world-sync`. */
export const WORLD_OBJECT_SOCKET_EVENTS = {
  CUT: 'object:cut',
  STATE: 'object:state',
  ERROR: 'object:error',
} as const;

/** Teto por página da lista de mudanças de uma região. */
export const WORLD_OBJECT_CHANGES_PAGE_SIZE = 50;

export const WORLD_OBJECT_ERROR_CODES = [
  'invalid_request',
  'unauthenticated',
  'rate_limited',
  'not_in_world',
  'unknown_object',
  'not_cuttable',
  'too_far',
  'already_cut',
  'unavailable',
] as const;
export type WorldObjectErrorCode = (typeof WORLD_OBJECT_ERROR_CODES)[number];

export const WorldRegionIdSchema = z.enum([FIXED_REGION.id]);
export const WorldObjectIdSchema = z.string().regex(/^-?\d{1,4}:-?\d{1,4}:\d{1,4}:\d{1,4}$/);
export const WorldObjectKindSchema = z.enum(WORLD_OBJECT_KINDS);

export const WorldObjectCutIntentSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  objectId: WorldObjectIdSchema,
});
export type WorldObjectCutIntent = z.infer<typeof WorldObjectCutIntentSchema>;

export const WorldObjectChangeSchema = z.strictObject({
  objectId: WorldObjectIdSchema,
  cutAtMs: z.number().nonnegative(),
  regrowAtMs: z.number().nonnegative(),
});

/** `serverNowMs` acerta o relógio do navegador: a árvore volta na mesma hora para todos. */
export const WorldObjectStateEventSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  change: WorldObjectChangeSchema,
  serverNowMs: z.number().nonnegative(),
});
export type WorldObjectStateEvent = z.infer<typeof WorldObjectStateEventSchema>;

export const WorldObjectErrorSchema = z.strictObject({
  code: z.enum(WORLD_OBJECT_ERROR_CODES),
  message: z.string(),
});
export type WorldObjectError = z.infer<typeof WorldObjectErrorSchema>;

export const WorldRegionParamsSchema = z.strictObject({ regionId: WorldRegionIdSchema });
export type WorldRegionParams = z.infer<typeof WorldRegionParamsSchema>;

export const WorldObjectChangesQuerySchema = z.strictObject({
  after: WorldObjectIdSchema.optional(),
});
export type WorldObjectChangesQuery = z.infer<typeof WorldObjectChangesQuerySchema>;

export const WorldObjectChangesPageSchema = z.strictObject({
  changes: z.array(WorldObjectChangeSchema).max(WORLD_OBJECT_CHANGES_PAGE_SIZE),
  nextAfter: WorldObjectIdSchema.nullable(),
  serverNowMs: z.number().nonnegative(),
});
export type WorldObjectChangesPage = z.infer<typeof WorldObjectChangesPageSchema>;
