import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  WORLD_OBJECT_SOCKET_EVENTS,
  WorldObjectCutIntentSchema,
  type WorldObjectErrorCode,
} from '@covenant/shared';
import type { Server } from 'socket.io';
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
import { WorldObjectsService, worldObjectError } from './world-objects.service';

export const CUT_RATE_LIMIT_MAX_ACTIONS = 4;
export const CUT_RATE_LIMIT_WINDOW_MS = 2_000;

/** Corte dos objetos fixos sobre `/ws/world-sync`: quem está no mapa vê a árvore sumir junto. */
@WebSocketGateway({ namespace: '/ws/world-sync' })
export class WorldObjectsGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  private readonly limiter = new WorldJoinRateLimiter(
    CUT_RATE_LIMIT_MAX_ACTIONS,
    CUT_RATE_LIMIT_WINDOW_MS,
  );

  constructor(
    private readonly objects: WorldObjectsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  handleDisconnect(client: WorldSyncSocket): void {
    this.limiter.release(client.id);
  }

  @SubscribeMessage(WORLD_OBJECT_SOCKET_EVENTS.CUT)
  async handleCut(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const actor = resolveWorldActionActor({
      client,
      limiter: this.limiter,
      onUnauthenticated: () => this.emitError(client, 'unauthenticated'),
      onRateLimited: () => this.emitError(client, 'rate_limited'),
    });
    if (!actor) return;
    const intent = WorldObjectCutIntentSchema.safeParse(body);
    if (!intent.success) {
      this.emitError(client, 'invalid_request');
      return;
    }
    await runGuardedSocketAction({
      logger: this.logger,
      context: WorldObjectsGateway.name,
      errorCode: 'WORLD_OBJECT_GATEWAY_HANDLER_FAILED',
      label: 'WorldObjects',
      event: WORLD_OBJECT_SOCKET_EVENTS.CUT,
      action: () => this.cut(client, intent.data),
      onFailure: () => this.emitError(client, 'unavailable'),
    });
  }

  private async cut(
    client: WorldSyncSocket,
    intent: Parameters<WorldObjectsService['cut']>[1],
  ): Promise<void> {
    const result = await this.objects.cut(client.id, intent, Date.now());
    if (result.kind === 'error') {
      client.emit(WORLD_OBJECT_SOCKET_EVENTS.ERROR, result.error);
      return;
    }
    const target = this.server?.to(buildMapRoom(intent.mapId)) ?? client;
    target.emit(WORLD_OBJECT_SOCKET_EVENTS.STATE, result.event);
  }

  private emitError(client: WorldSyncSocket, code: WorldObjectErrorCode): void {
    client.emit(WORLD_OBJECT_SOCKET_EVENTS.ERROR, worldObjectError(code));
  }
}
