import { WORLD_SYNC_SOCKET_EVENTS } from '@covenant/shared';
import type { Server } from 'socket.io';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { SessionRevocationNotifier } from '../auth/session-revocation.notifier';
import type { SessionService } from '../auth/session.service';
import {
  WorldSocketSessionResolver,
  readCookieFromHeader,
} from './world-socket-session.resolver';
import {
  WorldSyncGateway,
  type WorldSyncSocket,
  buildMapRoom,
} from './world-sync.gateway';
import { MAX_WORLD_JOINS_PER_WINDOW } from './world-sync-join.util';
import type { WorldSyncService } from './world-sync.service';

const ACCOUNT = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
  role: 'PLAYER' as const,
  familyId: 'family-1',
};

function createSocket(headers: Record<string, string | undefined>) {
  const roomEmit = jest.fn();
  const socket = {
    id: 'socket-1',
    connected: true,
    data: {} as Record<string, unknown>,
    handshake: { address: '127.0.0.1', headers },
    emit: jest.fn(),
    disconnect: jest.fn(),
    join: jest.fn().mockResolvedValue(undefined),
    leave: jest.fn().mockResolvedValue(undefined),
    to: jest.fn().mockReturnValue({ emit: roomEmit }),
  };
  return { socket, roomEmit, typed: socket as unknown as WorldSyncSocket };
}

function createGateway(account: typeof ACCOUNT | null) {
  const resolver = { resolve: jest.fn().mockResolvedValue(account) };
  const sync = {
    join: jest.fn().mockResolvedValue({
      snapshot: { mapId: 'porto-alvor', serverTimeMs: 1, avatars: [] },
      left: null,
      spawn: {
        mapId: 'porto-alvor',
        position: { x: 2, y: 0, z: 3 },
        restored: true,
      },
      initialState: {
        accountId: ACCOUNT.accountId,
        username: ACCOUNT.username,
        mapId: 'porto-alvor',
        seq: 0,
        position: { x: 2, y: 0, z: 3 },
        yawRad: 0,
        locomotion: 'idle',
        serverTimeMs: 1,
      },
    }),
    move: jest.fn(),
    teleport: jest.fn(),
    updateAppearance: jest.fn(),
    leave: jest.fn().mockResolvedValue({
      accountId: ACCOUNT.accountId,
      mapId: 'porto-alvor',
    }),
  };
  const revocations = new SessionRevocationNotifier();
  const logger = { emitEvent: jest.fn() };
  const gateway = new WorldSyncGateway(
    resolver as unknown as WorldSocketSessionResolver,
    sync as unknown as WorldSyncService,
    revocations,
    logger as unknown as StructuredLoggerService,
  );
  const serverEmit = jest.fn();
  const disconnectSockets = jest.fn();
  const except = jest.fn().mockReturnValue({ disconnectSockets });
  const roomIn = jest.fn().mockReturnValue({ disconnectSockets, except });
  gateway.server = {
    to: jest.fn().mockReturnValue({ emit: serverEmit }),
    in: roomIn,
    use: jest.fn(),
  } as unknown as Server;
  return {
    gateway,
    resolver,
    sync,
    logger,
    serverEmit,
    revocations,
    roomIn,
    except,
    disconnectSockets,
  };
}

describe('WorldSyncGateway (/ws/world-sync)', () => {
  it('parses the session cookie without regex and rejects oversized headers', () => {
    expect(
      readCookieFromHeader(
        'a=1; covenant_session=abc%20def; b=2',
        'covenant_session',
      ),
    ).toBe('abc def');
    expect(
      readCookieFromHeader('covenant_session=', 'covenant_session'),
    ).toBeUndefined();
    expect(
      readCookieFromHeader('covenant_session=%E0%A4%A', 'covenant_session'),
    ).toBeUndefined();
    expect(
      readCookieFromHeader('x'.repeat(9_000), 'covenant_session'),
    ).toBeUndefined();
    expect(readCookieFromHeader(undefined, 'covenant_session')).toBeUndefined();
  });

  it('only resolves fully authenticated sessions (MFA pending is refused)', async () => {
    const sessionService = {
      getCookieNames: () => ({ sessionCookieName: 'covenant_session' }),
      getSessionByRawSid: jest
        .fn()
        .mockResolvedValueOnce({ ...ACCOUNT, state: 'AUTHENTICATED' })
        .mockResolvedValueOnce({ ...ACCOUNT, state: 'MFA_PENDING' }),
    };
    const resolver = new WorldSocketSessionResolver(
      sessionService as unknown as SessionService,
    );
    expect(await resolver.resolve('covenant_session=sid')).toEqual(ACCOUNT);
    expect(await resolver.resolve('covenant_session=sid')).toBeNull();
  });

  it('disconnects unauthenticated or cross-origin handshakes', async () => {
    const { gateway, resolver } = createGateway(null);
    const anonymous = createSocket({});
    await gateway.handleConnection(anonymous.typed);
    expect(anonymous.socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR,
      { code: 'UNAUTHENTICATED' },
    );
    expect(anonymous.socket.disconnect).toHaveBeenCalledWith(true);

    const crossOrigin = createSocket({ origin: 'https://evil.example' });
    await gateway.handleConnection(crossOrigin.typed);
    expect(crossOrigin.socket.disconnect).toHaveBeenCalledWith(true);
    expect(resolver.resolve).toHaveBeenCalledTimes(1);
  });

  it('joins the map room, sends the snapshot and relays validated moves to peers', async () => {
    const { gateway, sync } = createGateway(ACCOUNT);
    const { socket, roomEmit, typed } = createSocket({ cookie: 'c=1' });
    await gateway.handleConnection(typed);
    expect(socket.data['account']).toEqual(ACCOUNT);

    await gateway.handleJoin(typed, { mapId: 'porto-alvor' });
    expect(socket.join).toHaveBeenCalledWith(buildMapRoom('porto-alvor'));
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT,
      expect.objectContaining({ mapId: 'porto-alvor' }),
    );
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.SPAWN,
      expect.objectContaining({ restored: true }),
    );
    expect(roomEmit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE,
      expect.objectContaining({ accountId: ACCOUNT.accountId, seq: 0 }),
    );

    await gateway.handleJoin(typed, { mapId: 'INVALID MAP' });
    expect(sync.join).toHaveBeenCalledTimes(1);

    const state = { mapId: 'porto-alvor', accountId: ACCOUNT.accountId };
    sync.move.mockResolvedValueOnce({
      kind: 'broadcast',
      state,
      correction: { seq: 2, position: { x: 0, y: 0, z: 0 } },
    });
    await gateway.handleMove(typed, {
      mapId: 'porto-alvor',
      seq: 2,
      position: { x: 0, y: 0, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      locomotion: 'idle',
    });
    expect(roomEmit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE,
      state,
    );
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.MOVE_CORRECTED,
      { seq: 2, position: { x: 0, y: 0, z: 0 } },
    );

    await gateway.handleMove(typed, { garbage: true });
    expect(sync.move).toHaveBeenCalledTimes(1);
  });

  it('relays a validated teleport to peers and confirms it to the caller', async () => {
    const { gateway, sync } = createGateway(ACCOUNT);
    const { socket, roomEmit, typed } = createSocket({ cookie: 'c=1' });
    const position = { x: 40, y: 2, z: -12 };
    const state = {
      mapId: 'porto-alvor',
      accountId: ACCOUNT.accountId,
      position,
    };
    const arrival = { mapId: 'porto-alvor', seq: 9, position };
    sync.teleport
      .mockResolvedValueOnce({ kind: 'teleported', state, arrival })
      .mockResolvedValueOnce({ kind: 'ignored' });
    const request = { mapId: 'porto-alvor', seq: 8, target: { x: 40, z: -12 } };

    await gateway.handleTeleport(typed, request);
    expect(roomEmit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE,
      state,
    );
    expect(socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.TELEPORTED,
      arrival,
    );

    await gateway.handleTeleport(typed, request);
    await gateway.handleTeleport(typed, { ...request, extra: true });
    await gateway.handleTeleport(typed, {
      ...request,
      target: { x: 1e9, z: 0 },
    });
    expect(sync.teleport).toHaveBeenCalledTimes(2);
    expect(socket.emit).toHaveBeenCalledTimes(1);
  });

  it('announces departures to the map room on disconnect', async () => {
    const { gateway, serverEmit } = createGateway(ACCOUNT);
    const { typed } = createSocket({});
    await gateway.handleDisconnect(typed);
    expect(serverEmit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT,
      { accountId: ACCOUNT.accountId, mapId: 'porto-alvor' },
    );
  });

  it('authenticates handshake via Socket.IO middleware before events and cleans up if disconnected mid-join', async () => {
    const { gateway, sync } = createGateway(ACCOUNT);
    let registeredMiddleware:
      ((socket: WorldSyncSocket, next: (err?: Error) => void) => void) | null =
      null;
    gateway.afterInit({
      use: (
        fn: (socket: WorldSyncSocket, next: (err?: Error) => void) => void,
      ) => {
        registeredMiddleware = fn;
      },
    } as unknown as Server);

    const { socket, typed } = createSocket({ cookie: 'c=1' });
    await new Promise<void>((resolve) => {
      registeredMiddleware?.(typed, () => resolve());
    });
    expect(socket.data['account']).toEqual(ACCOUNT);

    socket.connected = false;
    await gateway.handleJoin(typed, { mapId: 'porto-alvor' });
    expect(sync.leave).toHaveBeenCalledWith(socket.id);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('puts each socket in its account and session family rooms', async () => {
    const { gateway } = createGateway(ACCOUNT);
    const { socket, typed } = createSocket({ cookie: 'c=1' });
    await gateway.handleConnection(typed);
    expect(socket.join).toHaveBeenCalledWith([
      `account:${ACCOUNT.accountId}`,
      'family:family-1',
    ]);
  });

  it('drops world sockets when the session is revoked (logout, password reset, LGPD, other devices)', () => {
    const { gateway, revocations, roomIn, except, disconnectSockets } =
      createGateway(ACCOUNT);
    gateway.afterInit(gateway.server as Server);

    revocations.publish({ kind: 'account', accountId: ACCOUNT.accountId });
    expect(roomIn).toHaveBeenLastCalledWith(`account:${ACCOUNT.accountId}`);

    revocations.publish({
      kind: 'family',
      accountId: ACCOUNT.accountId,
      familyId: 'family-1',
    });
    expect(roomIn).toHaveBeenLastCalledWith('family:family-1');

    revocations.publish({
      kind: 'other-families',
      accountId: ACCOUNT.accountId,
      keepFamilyId: 'family-1',
    });
    expect(roomIn).toHaveBeenLastCalledWith(`account:${ACCOUNT.accountId}`);
    expect(except).toHaveBeenCalledWith('family:family-1');
    expect(disconnectSockets).toHaveBeenCalledTimes(3);
    expect(disconnectSockets).toHaveBeenCalledWith(true);

    gateway.onModuleDestroy();
    revocations.publish({ kind: 'account', accountId: ACCOUNT.accountId });
    expect(disconnectSockets).toHaveBeenCalledTimes(3);
  });

  it('runs two world:join on the same socket one after the other', async () => {
    const { gateway, sync } = createGateway(ACCOUNT);
    const { socket, typed } = createSocket({ cookie: 'c=1' });
    await gateway.handleConnection(typed);
    const firstResult: unknown = await sync.join();
    sync.join.mockClear();
    let releaseFirst: () => void = () => undefined;
    sync.join.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = () => resolve(firstResult);
        }),
    );

    const first = gateway.handleJoin(typed, { mapId: 'porto-alvor' });
    const second = gateway.handleJoin(typed, { mapId: 'porto-alvor' });
    await Promise.resolve();
    expect(sync.join).toHaveBeenCalledTimes(1);

    releaseFirst();
    await Promise.all([first, second]);
    expect(sync.join).toHaveBeenCalledTimes(2);
    expect(socket.leave).toHaveBeenCalledWith(buildMapRoom('porto-alvor'));
  });

  it('reserves connection slots before await and releases them when auth fails', async () => {
    const { gateway, resolver } = createGateway(ACCOUNT);
    const pendingResolvers: Array<(value: typeof ACCOUNT | null) => void> = [];
    resolver.resolve.mockImplementation(
      () =>
        new Promise((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );
    const sockets = Array.from({ length: 13 }, (_, idx) => {
      const created = createSocket({ cookie: `c=${idx}` });
      created.socket.id = `sock-${idx}`;
      return created;
    });

    const attempts = sockets.map((entry) =>
      gateway.handleConnection(entry.typed),
    );
    const overflow = sockets.at(-1);
    if (!overflow) {
      throw new Error('expected overflow socket');
    }
    expect(overflow.socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR,
      {
        code: 'CONNECTION_LIMIT',
      },
    );
    expect(overflow.socket.disconnect).toHaveBeenCalledWith(true);

    for (const resolve of pendingResolvers) resolve(null);
    await Promise.all(attempts);

    const retry = createSocket({ cookie: 'c=retry' });
    retry.socket.id = 'sock-retry';
    resolver.resolve.mockResolvedValueOnce(ACCOUNT);
    await gateway.handleConnection(retry.typed);
    expect(retry.socket.disconnect).not.toHaveBeenCalled();
  });

  it('echoes validated world:ping timestamps back as world:pong and drops malformed payloads', () => {
    const { gateway } = createGateway(ACCOUNT);
    const { socket, typed } = createSocket({ cookie: 'c=1' });

    gateway.handlePing(typed, { clientSentMs: 1234.5 });
    expect(socket.emit).toHaveBeenCalledWith(WORLD_SYNC_SOCKET_EVENTS.PONG, {
      clientSentMs: 1234.5,
      serverTimeMs: expect.any(Number) as unknown,
    });

    socket.emit.mockClear();
    gateway.handlePing(typed, { clientSentMs: -1 });
    gateway.handlePing(typed, { clientSentMs: 10, extra: true });
    expect(socket.emit).not.toHaveBeenCalled();
  });

  it('forwards characterId on world:join and broadcasts validated world:avatar-appearance updates', async () => {
    const { gateway, sync } = createGateway(ACCOUNT);
    const { socket, roomEmit, typed } = createSocket({ cookie: 'c=1' });
    const characterId = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
    const appearance = {
      bodyModel: 'female' as const,
      skinTone: 'sand' as const,
      hairStyle: 'long' as const,
      hairColor: 'copper' as const,
      outfitStyle: 'cloak' as const,
      outfitColor: 'slate' as const,
    };
    socket.data['account'] = ACCOUNT;

    await gateway.handleJoin(typed, { mapId: 'porto-alvor', characterId });
    expect(sync.join).toHaveBeenCalledWith(
      socket.id,
      ACCOUNT,
      'porto-alvor',
      expect.any(Number),
      characterId,
    );

    sync.updateAppearance.mockResolvedValueOnce({
      accountId: ACCOUNT.accountId,
      mapId: 'porto-alvor',
      appearance,
    });
    await gateway.handleAppearance(typed, {
      mapId: 'porto-alvor',
      characterId,
    });
    expect(sync.updateAppearance).toHaveBeenCalledWith(
      socket.id,
      { mapId: 'porto-alvor', characterId },
      expect.any(Number),
    );
    expect(roomEmit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_APPEARANCE,
      { accountId: ACCOUNT.accountId, mapId: 'porto-alvor', appearance },
    );

    roomEmit.mockClear();
    sync.updateAppearance.mockClear();
    await gateway.handleAppearance(typed, {
      mapId: 'porto-alvor',
      characterId: 'not-a-uuid',
    });
    await gateway.handleAppearance(typed, {
      mapId: 'porto-alvor',
      extra: true,
    });
    expect(sync.updateAppearance).not.toHaveBeenCalled();
    expect(roomEmit).not.toHaveBeenCalled();
  });
  function captureMiddleware(gateway: WorldSyncGateway) {
    let middleware:
      ((socket: WorldSyncSocket, next: (err?: Error) => void) => void) | null =
      null;
    gateway.afterInit({
      use: (
        fn: (socket: WorldSyncSocket, next: (err?: Error) => void) => void,
      ) => {
        middleware = fn;
      },
    } as unknown as Server);
    return (socket: WorldSyncSocket) =>
      new Promise<Error | undefined>((resolve) => {
        middleware?.(socket, (err) => resolve(err));
      });
  }

  it('turns handshake infra failures into SYNC_UNAVAILABLE (logged) and keeps UNAUTHENTICATED for missing sessions', async () => {
    const { gateway, resolver, logger } = createGateway(null);
    const runHandshake = captureMiddleware(gateway);

    const anonymous = createSocket({ cookie: 'c=1' });
    const denied = await runHandshake(anonymous.typed);
    expect(denied?.message).toBe('UNAUTHENTICATED');
    expect(logger.emitEvent).not.toHaveBeenCalled();

    resolver.resolve.mockRejectedValueOnce(new Error('redis caiu'));
    const broken = createSocket({ cookie: 'c=1' });
    const unavailable = await runHandshake(broken.typed);
    expect(unavailable?.message).toBe('SYNC_UNAVAILABLE');
    expect(broken.socket.data['account']).toBeUndefined();
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('redis caiu'),
      expect.objectContaining({
        errorCode: 'WORLD_SYNC_HANDSHAKE_UNAVAILABLE',
      }),
    );
  });

  it('rejects the connection with SYNC_UNAVAILABLE and frees the slot when session lookup throws', async () => {
    const { gateway, resolver, logger } = createGateway(ACCOUNT);
    resolver.resolve.mockRejectedValueOnce(new Error('postgres fora'));
    const broken = createSocket({ cookie: 'c=1' });

    await gateway.handleConnection(broken.typed);
    expect(broken.socket.emit).toHaveBeenCalledWith(
      WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR,
      { code: 'SYNC_UNAVAILABLE' },
    );
    expect(broken.socket.disconnect).toHaveBeenCalledWith(true);
    expect(logger.emitEvent).toHaveBeenCalledTimes(1);

    const retry = createSocket({ cookie: 'c=1' });
    await gateway.handleConnection(retry.typed);
    expect(retry.socket.disconnect).not.toHaveBeenCalled();
    expect(retry.socket.data['account']).toEqual(ACCOUNT);
  });

  it('rate-limits world:join per socket and resets the budget on disconnect', async () => {
    const { gateway, sync } = createGateway(ACCOUNT);
    const { typed } = createSocket({ cookie: 'c=1' });
    await gateway.handleConnection(typed);

    for (let attempt = 0; attempt <= MAX_WORLD_JOINS_PER_WINDOW; attempt++) {
      await gateway.handleJoin(typed, { mapId: 'porto-alvor' });
    }
    expect(sync.join).toHaveBeenCalledTimes(MAX_WORLD_JOINS_PER_WINDOW);

    await gateway.handleDisconnect(typed);
    await gateway.handleJoin(typed, { mapId: 'porto-alvor' });
    expect(sync.join).toHaveBeenCalledTimes(MAX_WORLD_JOINS_PER_WINDOW + 1);
  });
});
