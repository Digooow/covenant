import { createHash } from 'node:crypto';
import { Inject, Optional } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type WorldTickerEvent,
  type WorldTickerPublicEvent,
  toPublicWorldTickerEvent,
} from '@covenant/shared';
import type { Server, Socket } from 'socket.io';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import {
  WEBSOCKET_EDGE_POLICY,
  type WebSocketEdgePolicy,
  isAllowedWebSocketOrigin,
  resolveSocketClientIp,
} from './websocket-edge-policy';

const MAX_RECENT_TICKER_EVENTS = 12;
const MAX_CONNECTIONS_PER_IP = 10;
const MAX_TOTAL_CONNECTIONS = 1000;

@WebSocketGateway({
  namespace: '/ws/world',
})
export class WorldGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  private readonly recentEvents: WorldTickerPublicEvent[] = [];
  private readonly activeConnectionsByIp = new Map<string, number>();
  private readonly socketIpMap = new Map<string, string>();
  private totalConnections = 0;

  constructor(
    private readonly logger: StructuredLoggerService,
    @Inject(WEBSOCKET_EDGE_POLICY)
    private readonly edgePolicy: WebSocketEdgePolicy,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {}

  handleConnection(client: Socket): void {
    if (
      !isAllowedWebSocketOrigin(
        client.handshake.headers.origin,
        this.edgePolicy,
      )
    ) {
      client.disconnect(true);
      return;
    }

    const ip = resolveSocketClientIp(client, this.edgePolicy.trustProxy);
    const ipCount = this.activeConnectionsByIp.get(ip) ?? 0;

    if (
      this.totalConnections >= MAX_TOTAL_CONNECTIONS ||
      ipCount >= MAX_CONNECTIONS_PER_IP
    ) {
      const ipHash = createHash('sha256').update(ip).digest('hex').slice(0, 12);
      this.logger.emitEvent(
        'warn',
        `WebSocket connection limit reached (ipHash=${ipHash})`,
        {
          context: WorldGateway.name,
          errorCode: 'WS_CONNECTION_LIMIT_HIT',
        },
      );
      client.disconnect(true);
      return;
    }

    this.socketIpMap.set(client.id, ip);
    this.activeConnectionsByIp.set(ip, ipCount + 1);
    this.totalConnections += 1;
    this.telemetry?.recordWsConnectionDelta(1);

    if (this.recentEvents.length > 0) {
      client.emit('world:recent-events', this.recentEvents);
    }
  }

  handleDisconnect(client: Socket): void {
    const ip = this.socketIpMap.get(client.id);
    if (!ip) {
      return;
    }
    this.socketIpMap.delete(client.id);
    this.totalConnections = Math.max(0, this.totalConnections - 1);
    this.telemetry?.recordWsConnectionDelta(-1);

    const nextCount = (this.activeConnectionsByIp.get(ip) ?? 0) - 1;
    if (nextCount <= 0) {
      this.activeConnectionsByIp.delete(ip);
      return;
    }
    this.activeConnectionsByIp.set(ip, nextCount);
  }

  broadcastGlobalEvent(event: WorldTickerEvent): void {
    // Sockets anônimos recebem a projeção pública: sem accountId nem traceId.
    const publicEvent = toPublicWorldTickerEvent(event);
    this.recentEvents.unshift(publicEvent);
    if (this.recentEvents.length > MAX_RECENT_TICKER_EVENTS) {
      this.recentEvents.length = MAX_RECENT_TICKER_EVENTS;
    }

    // Cada réplica consome o ticker no próprio consumer group, então só avisa
    // os sockets dela; com o adaptador Redis ligado, um emit global repetiria
    // o evento uma vez por réplica.
    if (this.server) {
      this.server.local.emit('world:global-event', publicEvent);
    }

    this.telemetry?.recordWsBroadcast(event.eventType, event.traceId ?? null);
    this.logger.emitEvent('info', `World event broadcast: ${event.eventType}`, {
      context: WorldGateway.name,
      traceId: event.traceId,
    });
  }
}
