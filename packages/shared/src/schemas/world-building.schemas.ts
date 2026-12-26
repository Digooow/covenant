import * as z from 'zod';
import {
  BLUEPRINT_IDS,
  BUILD_MODES,
  BUILD_SNAP_MODES,
  BUILDING_REJECT_REASONS,
} from '../domain/world-building-rules';
import { WorldMapIdSchema, WorldVector3Schema } from './world-sync.schemas';

/** Eventos WebSocket de construção, plantio e povoados no namespace `/ws/world-sync` (`MEL-35`). */
export const WORLD_BUILDING_SOCKET_EVENTS = {
  PLACE: 'build:place',
  MOVE: 'build:move',
  REMOVE: 'build:remove',
  STATE: 'build:state',
  ERROR: 'build:error',
} as const;

export const BUILD_ERROR_CODES = [
  ...BUILDING_REJECT_REASONS,
  'invalid_request',
  'rate_limited',
  'not_found',
  'unavailable',
] as const;
export type BuildErrorCode = (typeof BUILD_ERROR_CODES)[number];

export const BuildSnapModeSchema = z.enum(BUILD_SNAP_MODES);
export const BuildModeSchema = z.enum(BUILD_MODES);
export const BuildBlueprintIdSchema = z.enum(BLUEPRINT_IDS);
export const BuildErrorCodeSchema = z.enum(BUILD_ERROR_CODES);

export const BuildPlacementIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9:_-]+$/);

const yawRadSchema = z
  .number()
  .min(-2 * Math.PI)
  .max(2 * Math.PI);

export const BuildPlaceIntentSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  mode: BuildModeSchema,
  blueprintId: BuildBlueprintIdSchema,
  snapMode: BuildSnapModeSchema,
  position: WorldVector3Schema.strict(),
  yawRad: yawRadSchema.default(0),
});
export type BuildPlaceIntent = z.infer<typeof BuildPlaceIntentSchema>;

export const BuildMoveIntentSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  placementId: BuildPlacementIdSchema,
  mode: BuildModeSchema,
  snapMode: BuildSnapModeSchema,
  position: WorldVector3Schema.strict(),
  yawRad: yawRadSchema.default(0),
});
export type BuildMoveIntent = z.infer<typeof BuildMoveIntentSchema>;

export const BuildRemoveIntentSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  placementId: BuildPlacementIdSchema,
  mode: BuildModeSchema,
});
export type BuildRemoveIntent = z.infer<typeof BuildRemoveIntentSchema>;

export const BuildPlacementStateSchema = z.strictObject({
  placementId: BuildPlacementIdSchema,
  mapId: WorldMapIdSchema,
  blueprintId: BuildBlueprintIdSchema,
  ownerAccountId: z.uuid(),
  mode: BuildModeSchema,
  snapMode: BuildSnapModeSchema,
  position: WorldVector3Schema.strict(),
  yawRad: yawRadSchema,
  placedAtMs: z.number().nonnegative(),
  updatedAtMs: z.number().nonnegative(),
});
export type BuildPlacementState = z.infer<typeof BuildPlacementStateSchema>;

export const BuildStateActionSchema = z.enum(['placed', 'moved', 'removed']);
export type BuildStateAction = z.infer<typeof BuildStateActionSchema>;

export const BuildStateEventSchema = z.strictObject({
  action: BuildStateActionSchema,
  mapId: WorldMapIdSchema,
  placementId: BuildPlacementIdSchema,
  placement: BuildPlacementStateSchema.optional(),
  serverTimeMs: z.number().nonnegative(),
});
export type BuildStateEvent = z.infer<typeof BuildStateEventSchema>;

export const BuildErrorEventSchema = z.strictObject({
  reason: BuildErrorCodeSchema,
  message: z.string().min(1).max(200),
  placementId: BuildPlacementIdSchema.optional(),
  blueprintId: BuildBlueprintIdSchema.optional(),
  serverTimeMs: z.number().nonnegative(),
});
export type BuildErrorEvent = z.infer<typeof BuildErrorEventSchema>;
