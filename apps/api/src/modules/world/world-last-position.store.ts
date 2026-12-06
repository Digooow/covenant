import { Injectable } from '@nestjs/common';
import {
  WORLD_SYNC_LIMITS,
  type WorldMapId,
  type WorldVector3,
  WorldVector3Schema,
} from '@covenant/shared';
import { RedisService } from '../../infra/redis.service';

export function buildLastPositionKey(
  mapId: WorldMapId,
  accountId: string,
): string {
  return `world:last-position:{${mapId}}:${accountId}`;
}

function parsePosition(raw: string | null): WorldVector3 | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = WorldVector3Schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

@Injectable()
export class WorldLastPositionStore {
  constructor(private readonly redis: RedisService) {}

  async read(
    mapId: WorldMapId,
    accountId: string,
  ): Promise<WorldVector3 | null> {
    const raw = await this.redis.getString(
      buildLastPositionKey(mapId, accountId),
    );
    return parsePosition(raw);
  }

  async save(
    mapId: WorldMapId,
    accountId: string,
    position: WorldVector3,
  ): Promise<void> {
    await this.redis.setStringEx(
      buildLastPositionKey(mapId, accountId),
      WORLD_SYNC_LIMITS.LAST_POSITION_TTL_SEC,
      JSON.stringify(position),
    );
  }
}
