import * as z from 'zod';
import { CharacterAppearanceSchema } from './character.schemas';
import type { AccountRole } from './rbac.schemas';

export const WORLD_SYNC_SOCKET_EVENTS = {
  JOIN: 'world:join',
  MOVE: 'world:move',
  APPEARANCE_UPDATE: 'world:appearance',
  SNAPSHOT: 'world:snapshot',
  AVATAR_STATE: 'world:avatar-state',
  AVATAR_APPEARANCE: 'world:avatar-appearance',
  AVATAR_LEFT: 'world:avatar-left',
  MOVE_CORRECTED: 'world:move-corrected',
  SYNC_ERROR: 'world:sync-error',
  SPAWN: 'world:spawn',
  TELEPORT: 'world:teleport',
  TELEPORTED: 'world:teleported',
  PING: 'world:ping',
  PONG: 'world:pong',
} as const;

/**
 * Códigos de erro do world-sync: `connect_error.message` do handshake e
 * `code` do evento `world:sync-error`. `SYNC_UNAVAILABLE` é falha transitória
 * de infraestrutura (Redis/Postgres): o cliente tenta de novo sem renovar a sessão.
 */
export const WORLD_SYNC_ERROR_CODES = {
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  SYNC_UNAVAILABLE: 'SYNC_UNAVAILABLE',
  CONNECTION_LIMIT: 'CONNECTION_LIMIT',
} as const;

export type WorldSyncErrorCode =
  (typeof WORLD_SYNC_ERROR_CODES)[keyof typeof WORLD_SYNC_ERROR_CODES];

export const WorldSyncErrorSchema = z.object({
  code: z.string().max(64),
});

export const WORLD_SYNC_LIMITS = {
  CLIENT_SEND_RATE_HZ: 10,
  MAX_MOVES_PER_SECOND: 20,
  MAX_WALK_SPEED_MPS: 5.5,
  MAX_RUN_SPEED_MPS: 8.4,
  MAX_SPRINT_SPEED_MPS: 12.5,
  MAX_VERTICAL_SPEED_MPS: 12,
  SPEED_TOLERANCE_FACTOR: 1.35,
  MAX_STEP_WINDOW_MS: 1_000,
  POSITION_EPSILON_M: 0.05,
  WORLD_HALF_EXTENT_M: 110_000,
  WORLD_MIN_ALTITUDE_M: -64,
  WORLD_MAX_ALTITUDE_M: 12_000,
  PRESENCE_TTL_SEC: 45,
  PRESENCE_PERSIST_INTERVAL_MS: 500,
  MAX_AVATARS_PER_SNAPSHOT: 64,
  REMOTE_INTERPOLATION_DELAY_MS: 150,
  LAST_POSITION_TTL_SEC: 60 * 60 * 24 * 30,
  LAST_POSITION_PERSIST_INTERVAL_MS: 5_000,
  TELEPORT_SNAP_DISTANCE_M: 50,
  TELEPORT_LIFT_M: 0.4,
  PING_INTERVAL_MS: 5_000,
} as const;

export const WORLD_MAP_IDS = ['atlas', 'porto-alvor', 'covenant-haven'] as const;

export const DEFAULT_WORLD_MAP_ID = 'atlas' as const;

export const WorldMapIdSchema = z.enum(WORLD_MAP_IDS);

export type WorldMapId = z.infer<typeof WorldMapIdSchema>;

const coordinate = z
  .number()
  .min(-WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M)
  .max(WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M);

export const WorldVector3Schema = z.object({
  x: coordinate,
  y: z
    .number()
    .min(WORLD_SYNC_LIMITS.WORLD_MIN_ALTITUDE_M)
    .max(WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M),
  z: coordinate,
});

export type WorldVector3 = z.infer<typeof WorldVector3Schema>;

export const AvatarLocomotionSchema = z.enum(['idle', 'walk', 'run', 'jump', 'fall']);

export type AvatarLocomotion = z.infer<typeof AvatarLocomotionSchema>;

const sequence = z.int().min(0).max(2_147_483_647);
const yawRad = z
  .number()
  .min(-2 * Math.PI)
  .max(2 * Math.PI);

export const WorldJoinRequestSchema = z.object({
  mapId: WorldMapIdSchema,
  characterId: z.uuid().optional(),
});

export type WorldJoinRequest = z.infer<typeof WorldJoinRequestSchema>;

export const WorldAppearanceUpdateSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  characterId: z.uuid().optional(),
});

export type WorldAppearanceUpdate = z.infer<typeof WorldAppearanceUpdateSchema>;

export const WorldMoveIntentSchema = z.object({
  mapId: WorldMapIdSchema,
  seq: sequence,
  position: WorldVector3Schema,
  velocity: z.object({ x: z.number(), y: z.number(), z: z.number() }),
  yawRad,
  locomotion: AvatarLocomotionSchema,
});

export type WorldMoveIntent = z.infer<typeof WorldMoveIntentSchema>;

export const WorldAvatarStateSchema = z.object({
  accountId: z.uuid(),
  username: z.string().min(1).max(32),
  mapId: WorldMapIdSchema,
  seq: sequence,
  position: WorldVector3Schema,
  yawRad,
  locomotion: AvatarLocomotionSchema,
  serverTimeMs: z.number().nonnegative(),
  appearance: CharacterAppearanceSchema.optional(),
});

export type WorldAvatarState = z.infer<typeof WorldAvatarStateSchema>;

export const WorldAvatarAppearanceSchema = z.object({
  accountId: z.uuid(),
  mapId: WorldMapIdSchema,
  appearance: CharacterAppearanceSchema,
});

export type WorldAvatarAppearance = z.infer<typeof WorldAvatarAppearanceSchema>;

export const WorldPresenceSnapshotSchema = z.object({
  mapId: WorldMapIdSchema,
  serverTimeMs: z.number().nonnegative(),
  avatars: z.array(WorldAvatarStateSchema).max(WORLD_SYNC_LIMITS.MAX_AVATARS_PER_SNAPSHOT),
});

export type WorldPresenceSnapshot = z.infer<typeof WorldPresenceSnapshotSchema>;

export const WorldAvatarLeftSchema = z.object({
  accountId: z.uuid(),
  mapId: WorldMapIdSchema,
});

export type WorldAvatarLeft = z.infer<typeof WorldAvatarLeftSchema>;

export const WorldMoveCorrectionSchema = z.object({
  /** Opcional enquanto o servidor não envia; quando vier, o cliente descarta correções de outro mapa. */
  mapId: WorldMapIdSchema.optional(),
  seq: sequence,
  position: WorldVector3Schema,
});

export type WorldMoveCorrection = z.infer<typeof WorldMoveCorrectionSchema>;

export const WorldSpawnSchema = z.object({
  mapId: WorldMapIdSchema,
  position: WorldVector3Schema,
  restored: z.boolean(),
});

export type WorldSpawn = z.infer<typeof WorldSpawnSchema>;

export const WORLD_TELEPORT_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>(['ADMIN']);

export function canTeleportInWorld(role: AccountRole | null | undefined): boolean {
  return role !== null && role !== undefined && WORLD_TELEPORT_ROLES.has(role);
}

export const WorldPlanarPointSchema = z.strictObject({ x: coordinate, z: coordinate });

export type WorldPlanarPoint = z.infer<typeof WorldPlanarPointSchema>;

export const WorldTeleportRequestSchema = z.strictObject({
  mapId: WorldMapIdSchema,
  seq: sequence,
  target: WorldPlanarPointSchema,
});

export type WorldTeleportRequest = z.infer<typeof WorldTeleportRequestSchema>;

export const WorldTeleportedSchema = z.object({
  mapId: WorldMapIdSchema,
  seq: sequence,
  position: WorldVector3Schema,
});

export type WorldTeleported = z.infer<typeof WorldTeleportedSchema>;

export const WorldPingSchema = z.strictObject({
  clientSentMs: z.number().nonnegative(),
});
export const WorldPongSchema = z.object({
  clientSentMs: z.number().nonnegative(),
  serverTimeMs: z.number().nonnegative(),
});
