import { WORLD_OBJECT_SOCKET_EVENTS } from '@covenant/shared';
import type { Socket } from 'socket.io-client';
import { describe, expect, it, vi } from 'vitest';
import { WorldObjectChannel } from './world-object-channel';

const STATE = {
  mapId: 'atlas',
  change: { objectId: '68:60:1:1', cutAtMs: 1, regrowAtMs: 2 },
  serverNowMs: 1,
};

function setup() {
  const handlers = new Map<string, (raw?: unknown) => void>();
  const socket = {
    connected: true,
    emit: vi.fn(),
    on: (event: string, handler: (raw?: unknown) => void) => handlers.set(event, handler),
  };
  const channel = new WorldObjectChannel();
  const listeners = { onState: vi.fn(), onError: vi.fn(), onReconnect: vi.fn() };
  const stop = channel.listen(listeners);
  channel.attach(socket as unknown as Socket, 'atlas');
  return { channel, handlers, listeners, socket, stop };
}

describe('WorldObjectChannel', () => {
  it('pede o corte ao servidor só com conexão', () => {
    const { channel, socket } = setup();
    expect(channel.cut('68:60:1:1')).toBe(true);
    expect(socket.emit).toHaveBeenCalledWith(WORLD_OBJECT_SOCKET_EVENTS.CUT, {
      mapId: 'atlas',
      objectId: '68:60:1:1',
    });
    socket.connected = false;
    expect(channel.cut('68:60:1:1')).toBe(false);
    expect(new WorldObjectChannel().cut('68:60:1:1')).toBe(false);
  });

  it('entrega mudança, erro e volta da conexão, e ignora o que veio torto', () => {
    const { handlers, listeners, stop } = setup();
    handlers.get(WORLD_OBJECT_SOCKET_EVENTS.STATE)?.(STATE);
    handlers.get(WORLD_OBJECT_SOCKET_EVENTS.STATE)?.({ change: 'nada' });
    expect(listeners.onState).toHaveBeenCalledExactlyOnceWith(STATE);
    handlers.get(WORLD_OBJECT_SOCKET_EVENTS.ERROR)?.({ code: 'too_far', message: 'Perto.' });
    expect(listeners.onError).toHaveBeenCalledWith('Perto.');
    handlers.get('connect')?.();
    expect(listeners.onReconnect).toHaveBeenCalledOnce();
    stop();
    handlers.get('connect')?.();
    expect(listeners.onReconnect).toHaveBeenCalledOnce();
  });
});
