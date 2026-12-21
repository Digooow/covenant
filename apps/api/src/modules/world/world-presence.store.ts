import { Injectable } from '@nestjs/common';
import {
  WORLD_SYNC_LIMITS,
  type WorldAvatarState,
  WorldAvatarStateSchema,
  type WorldMapId,
} from '@covenant/shared';
import { RedisService } from '../../infra/redis.service';
import {
  LEAVE_CONNECTION_LUA_SCRIPT,
  REGISTER_CONNECTION_LUA_SCRIPT,
  REMOVE_PRESENCE_LUA_SCRIPT,
  SNAPSHOT_PRESENCE_LUA_SCRIPT,
  UPSERT_PRESENCE_LUA_SCRIPT,
} from './world-presence.lua';

const PRESENCE_TTL_MS = WORLD_SYNC_LIMITS.PRESENCE_TTL_SEC * 1000;

export function buildPresenceKeys(
  mapId: WorldMapId,
): readonly [string, string] {
  const base = `world:presence:{${mapId}}`;
  return [base, `${base}:seen`];
}

export function buildPresenceConnectionKey(
  mapId: WorldMapId,
  accountId: string,
): string {
  return `world:presence:{${mapId}}:conns:${accountId}`;
}

function parseAvatarState(raw: unknown): WorldAvatarState | null {
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed = WorldAvatarStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

@Injectable()
export class WorldPresenceStore {
  constructor(private readonly redis: RedisService) {}

  async upsert(state: WorldAvatarState, nowMs: number): Promise<void> {
    await this.redis.evalScript(
      'world_presence_upsert',
      UPSERT_PRESENCE_LUA_SCRIPT,
      buildPresenceKeys(state.mapId),
      [
        state.accountId,
        JSON.stringify(state),
        String(nowMs),
        String(PRESENCE_TTL_MS),
      ],
    );
  }

  async snapshot(
    mapId: WorldMapId,
    nowMs: number,
  ): Promise<WorldAvatarState[]> {
    const raw = await this.redis.evalScript(
      'world_presence_snapshot',
      SNAPSHOT_PRESENCE_LUA_SCRIPT,
      buildPresenceKeys(mapId),
      [
        String(nowMs),
        String(PRESENCE_TTL_MS),
        String(WORLD_SYNC_LIMITS.MAX_AVATARS_PER_SNAPSHOT),
      ],
    );
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw
      .map((entry) => parseAvatarState(entry))
      .filter((entry): entry is WorldAvatarState => entry !== null);
  }

  async remove(mapId: WorldMapId, accountId: string): Promise<void> {
    await this.redis.evalScript(
      'world_presence_remove',
      REMOVE_PRESENCE_LUA_SCRIPT,
      buildPresenceKeys(mapId),
      [accountId],
    );
  }

  async registerConnection(
    mapId: WorldMapId,
    accountId: string,
    connectionId: string,
    nowMs: number,
  ): Promise<void> {
    await this.redis.evalScript(
      'world_presence_register_conn',
      REGISTER_CONNECTION_LUA_SCRIPT,
      [buildPresenceConnectionKey(mapId, accountId)],
      [connectionId, String(nowMs), String(PRESENCE_TTL_MS)],
    );
  }

  async unregisterConnectionAndRemoveIfLast(
    mapId: WorldMapId,
    accountId: string,
    connectionId: string,
    nowMs: number,
  ): Promise<boolean> {
    const remaining = await this.redis.evalScript(
      'world_presence_leave_conn',
      LEAVE_CONNECTION_LUA_SCRIPT,
      [
        ...buildPresenceKeys(mapId),
        buildPresenceConnectionKey(mapId, accountId),
      ],
      [connectionId, accountId, String(nowMs), String(PRESENCE_TTL_MS)],
    );
    return Number(remaining) === 0;
  }
}
