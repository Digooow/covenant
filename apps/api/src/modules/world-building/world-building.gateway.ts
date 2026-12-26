import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type BuildErrorCode,
  BuildMoveIntentSchema,
  BuildPlaceIntentSchema,
  BuildRemoveIntentSchema,
  WORLD_BUILDING_SOCKET_EVENTS,
} from '@covenant/shared';
import type { Server } from 'socket.io';
import type { z } from 'zod';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  buildMapRoom,
  type WorldSyncSocket,
} from '../world/world-sync.gateway';
import {
  resolveWorldActionActor,
  runGuardedSocketAction,
} from '../world/world-sync-handshake.util';
import { WorldJoinRateLimiter } from '../world/world-sync-join.util';
import {
  type BuildingActionResult,
  type BuildingActor,
  WorldBuildingService,
  buildErrorEvent,
} from './world-building.service';

export const BUILD_RATE_LIMIT_MAX_ACTIONS = 6;
export const BUILD_RATE_LIMIT_WINDOW_MS = 10_000;

/**
 * Handlers autoritativos de construção, plantio e povoados sobre `/ws/world-sync`
 * (`MEL-35`): rate limit dedicado de 6 ações / 10 s e validação Zod `.strict()`.
 */
@WebSocketGateway({ namespace: '/ws/world-sync' })
export class WorldBuildingGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  private readonly limiter = new WorldJoinRateLimiter(
    BUILD_RATE_LIMIT_MAX_ACTIONS,
    BUILD_RATE_LIMIT_WINDOW_MS,
  );

  constructor(
    private readonly building: WorldBuildingService,
    private readonly logger: StructuredLoggerService,
  ) {}

  handleDisconnect(client: WorldSyncSocket): void {
    this.limiter.release(client.id);
  }

  @SubscribeMessage(WORLD_BUILDING_SOCKET_EVENTS.PLACE)
  handlePlace(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    return this.dispatch(
      client,
      WORLD_BUILDING_SOCKET_EVENTS.PLACE,
      BuildPlaceIntentSchema,
      body,
      (actor, data, nowMs) => this.building.place(actor, data, nowMs),
    );
  }

  @SubscribeMessage(WORLD_BUILDING_SOCKET_EVENTS.MOVE)
  handleMove(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    return this.dispatch(
      client,
      WORLD_BUILDING_SOCKET_EVENTS.MOVE,
      BuildMoveIntentSchema,
      body,
      (actor, data, nowMs) => this.building.move(actor, data, nowMs),
    );
  }

  @SubscribeMessage(WORLD_BUILDING_SOCKET_EVENTS.REMOVE)
  handleRemove(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    return this.dispatch(
      client,
      WORLD_BUILDING_SOCKET_EVENTS.REMOVE,
      BuildRemoveIntentSchema,
      body,
      (actor, data, nowMs) => this.building.remove(actor, data, nowMs),
    );
  }

  private async dispatch<T>(
    client: WorldSyncSocket,
    event: string,
    schema: z.ZodType<T>,
    body: unknown,
    execute: (
      actor: BuildingActor,
      data: T,
      nowMs: number,
    ) => Promise<BuildingActionResult>,
  ): Promise<void> {
    const actor = this.actorOf(client);
    if (!actor) return;
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      this.emitError(client, 'invalid_request');
      return;
    }
    await runGuardedSocketAction({
      logger: this.logger,
      context: WorldBuildingGateway.name,
      errorCode: 'WORLD_BUILD_GATEWAY_HANDLER_FAILED',
      label: 'WorldBuilding',
      event,
      action: async () => {
        const result = await execute(actor, parsed.data, Date.now());
        if (result.kind !== 'ok') {
          client.emit(WORLD_BUILDING_SOCKET_EVENTS.ERROR, result.error);
          return;
        }
        this.broadcastState(client, result.event);
      },
      onFailure: () => this.emitError(client, 'unavailable'),
    });
  }

  private broadcastState(
    client: WorldSyncSocket,
    event: Extract<BuildingActionResult, { kind: 'ok' }>['event'],
  ): void {
    if (this.server) {
      this.server
        .to(buildMapRoom(event.mapId))
        .emit(WORLD_BUILDING_SOCKET_EVENTS.STATE, event);
      return;
    }
    client.emit(WORLD_BUILDING_SOCKET_EVENTS.STATE, event);
  }

  private actorOf(client: WorldSyncSocket): BuildingActor | null {
    const base = resolveWorldActionActor({
      client,
      limiter: this.limiter,
      onUnauthenticated: () => this.emitError(client, 'invalid_request'),
      onRateLimited: () => this.emitError(client, 'rate_limited'),
    });
    if (!base) return null;
    return { ...base, role: client.data.account?.role ?? 'PLAYER' };
  }

  private emitError(client: WorldSyncSocket, reason: BuildErrorCode): void {
    client.emit(
      WORLD_BUILDING_SOCKET_EVENTS.ERROR,
      buildErrorEvent(reason, Date.now()),
    );
  }
}
