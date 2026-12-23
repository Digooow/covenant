import {
  type WorldTickerEvent,
  toPublicWorldTickerEvent,
} from '@covenant/shared';
import type { Server, Socket } from 'socket.io';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WebSocketEdgePolicy } from './websocket-edge-policy';
import { WorldGateway } from './world.gateway';

const DEFAULT_EDGE_POLICY: WebSocketEdgePolicy = {
  trustProxy: 0,
  allowedOrigins: ['http://localhost:4200'],
  allowMissingOrigin: true,
  originSecret: '',
};

function createSocketMock(id: string, ip: string) {
  const emit = jest.fn();
  const disconnect = jest.fn();
  const socket = {
    id,
    handshake: {
      address: ip,
      headers: {},
    },
    emit,
    disconnect,
  } as unknown as Socket;
  return { socket, emit, disconnect };
}

describe('WorldGateway (WebSocket CORS & connection quota)', () => {
  it('disconnects handshakes from disallowed origins', () => {
    const logger = new StructuredLoggerService();
    const gateway = new WorldGateway(logger, {
      trustProxy: 0,
      allowedOrigins: ['https://covenant.pages.dev'],
      allowMissingOrigin: false,
      originSecret: '',
    });
    const blocked = {
      id: 'sock-blocked',
      handshake: {
        address: '203.0.113.10',
        headers: { origin: 'https://evil.example' },
      },
      emit: jest.fn(),
      disconnect: jest.fn(),
    } as unknown as Socket;

    gateway.handleConnection(blocked);

    expect(blocked.disconnect).toHaveBeenCalledWith(true);
    expect(blocked.emit).not.toHaveBeenCalled();
  });

  it('delivers recent events, enforces per-IP connection quota, and frees slots on disconnect', () => {
    const logger = new StructuredLoggerService();
    const emitEventSpy = jest
      .spyOn(logger, 'emitEvent')
      .mockImplementation(() => undefined);

    const gateway = new WorldGateway(logger, DEFAULT_EDGE_POLICY);
    const sampleEvent: WorldTickerEvent = {
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      eventType: 'character.created',
      accountId: '550e8400-e29b-41d4-a716-446655440001',
      username: 'Elena_Bastion',
      summary: 'Elena_Bastion forjou o personagem Kael na cidadela.',
      occurredAt: '2026-11-22T20:00:00.000Z',
      traceId: null,
    };
    gateway.broadcastGlobalEvent(sampleEvent);

    const sockets = Array.from({ length: 10 }, (_, idx) =>
      createSocketMock(`sock-${idx}`, '203.0.113.10'),
    );
    for (const item of sockets) {
      gateway.handleConnection(item.socket);
      expect(item.disconnect).not.toHaveBeenCalled();
      expect(item.emit).toHaveBeenCalledWith('world:recent-events', [
        toPublicWorldTickerEvent(sampleEvent),
      ]);
    }

    const eleventh = createSocketMock('sock-11', '203.0.113.10');
    gateway.handleConnection(eleventh.socket);
    expect(eleventh.disconnect).toHaveBeenCalledWith(true);
    expect(emitEventSpy).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('ipHash='),
      expect.objectContaining({ errorCode: 'WS_CONNECTION_LIMIT_HIT' }),
    );
    expect(emitEventSpy).not.toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('203.0.113.10'),
      expect.anything(),
    );

    const firstSocket = sockets[0];
    if (!firstSocket) {
      throw new Error('Expected initial socket mock');
    }
    gateway.handleDisconnect(firstSocket.socket);
    const replacement = createSocketMock('sock-12', '203.0.113.10');
    gateway.handleConnection(replacement.socket);
    expect(replacement.disconnect).not.toHaveBeenCalled();
  });

  it('resolves client IP from the trusted rightmost proxy hop when trustProxy=1 to block X-Forwarded-For spoofing', () => {
    const logger = new StructuredLoggerService();
    jest.spyOn(logger, 'emitEvent').mockImplementation(() => undefined);
    const gateway = new WorldGateway(logger, {
      ...DEFAULT_EDGE_POLICY,
      trustProxy: 1,
    });

    for (let i = 0; i < 10; i += 1) {
      const disconnect = jest.fn();
      const spoofed = {
        id: `spoof-${i}`,
        handshake: {
          address: '10.0.0.5',
          headers: {
            'x-forwarded-for': `198.18.0.${i + 1}, 198.51.100.77`,
          },
        },
        emit: jest.fn(),
        disconnect,
      } as unknown as Socket;
      gateway.handleConnection(spoofed);
      expect(disconnect).not.toHaveBeenCalled();
    }

    const disconnectEleventh = jest.fn();
    const eleventh = {
      id: 'spoof-10',
      handshake: {
        address: '10.0.0.5',
        headers: {
          'x-forwarded-for': '203.0.113.250, 198.51.100.77',
        },
      },
      emit: jest.fn(),
      disconnect: disconnectEleventh,
    } as unknown as Socket;
    gateway.handleConnection(eleventh);
    expect(disconnectEleventh).toHaveBeenCalledWith(true);
  });

  it('announces a ticker event only to the sockets of this replica', () => {
    const logger = new StructuredLoggerService();
    jest.spyOn(logger, 'emitEvent').mockImplementation(() => undefined);
    const gateway = new WorldGateway(logger, DEFAULT_EDGE_POLICY);
    const localEmit = jest.fn();
    const globalEmit = jest.fn();
    gateway.server = {
      local: { emit: localEmit },
      emit: globalEmit,
    } as unknown as Server;
    const event: WorldTickerEvent = {
      eventId: '550e8400-e29b-41d4-a716-446655440002',
      eventType: 'character.created',
      accountId: '550e8400-e29b-41d4-a716-446655440001',
      username: 'Elena_Bastion',
      summary: 'Elena_Bastion forjou o personagem Kael na cidadela.',
      occurredAt: '2026-11-22T20:00:00.000Z',
      traceId: null,
    };

    gateway.broadcastGlobalEvent(event);

    const calls = localEmit.mock.calls as unknown[][];
    const emitted: unknown = calls[0]?.[1];
    expect(emitted).toEqual(toPublicWorldTickerEvent(event));
    expect(emitted).not.toHaveProperty('accountId');
    expect(emitted).not.toHaveProperty('traceId');
    expect(globalEmit).not.toHaveBeenCalled();
  });
});
