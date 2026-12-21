import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type CharacterAppearance,
  DEFAULT_WORLD_MAP_ID,
  WORLD_SYNC_LIMITS,
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarAppearance,
  type WorldAvatarLeft,
  type WorldAvatarState,
  type WorldMoveCorrection,
  type WorldPresenceSnapshot,
  type WorldSpawn,
} from '@covenant/shared';
import { type Socket, io } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { InfraProbesService } from '../src/infra/infra-probes.service';
import { KafkaService } from '../src/infra/kafka.service';
import { PrismaService } from '../src/infra/prisma.service';
import { RedisService } from '../src/infra/redis.service';
import { SessionService } from '../src/modules/auth/session.service';

const STEP_ACCEPTED_AT_ANY_ELAPSED_M = WORLD_SYNC_LIMITS.POSITION_EPSILON_M / 2;

interface WorldRedisMock {
  readonly ping: jest.Mock;
  readonly getString: jest.Mock;
  readonly setStringEx: jest.Mock;
  readonly evalScript: jest.Mock;
  readonly onModuleDestroy: jest.Mock;
}

function createWorldRedisMock(): WorldRedisMock {
  const kv = new Map<string, string>();
  const presenceByMap = new Map<string, Map<string, string>>();

  return {
    ping: jest.fn().mockResolvedValue('PONG'),
    getString: jest.fn((key: string) => Promise.resolve(kv.get(key) ?? null)),
    setStringEx: jest.fn((key: string, _ttl: number, value: string) => {
      kv.set(key, value);
      return Promise.resolve();
    }),
    evalScript: jest.fn(
      (name: string, _script: string, keys: string[], args: string[]) => {
        const baseKey = keys[0] ?? 'world:presence:{atlas}';
        const bucket = presenceByMap.get(baseKey) ?? new Map<string, string>();
        presenceByMap.set(baseKey, bucket);

        if (name === 'world_presence_upsert') {
          const accountId = args[0] ?? '';
          const serialized = args[1] ?? '';
          bucket.set(accountId, serialized);
          return Promise.resolve(1);
        }
        if (name === 'world_presence_snapshot') {
          return Promise.resolve(Array.from(bucket.values()));
        }
        if (name === 'world_presence_remove') {
          bucket.delete(args[0] ?? '');
          return Promise.resolve(1);
        }
        return Promise.resolve(null);
      },
    ),
    onModuleDestroy: jest.fn(),
  };
}

function waitForEvent<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Socket.IO event "${event}"`));
    }, 5_000);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function connectWorldClient(baseUrl: string, rawSid?: string): Socket {
  return io(`${baseUrl}/ws/world-sync`, {
    transports: ['websocket'],
    forceNew: true,
    extraHeaders: rawSid
      ? {
          Origin: 'http://localhost:4200',
          Cookie: `covenant_session=${rawSid}`,
        }
      : { Origin: 'http://localhost:4200' },
  });
}

describe('WorldSyncGateway WebSocket Multiplayer (e2e)', () => {
  let app: INestApplication<Server>;
  let baseUrl: string;
  const openSockets: Socket[] = [];

  const accountsBySid = new Map([
    [
      'sid-player-1',
      {
        accountId: '550e8400-e29b-41d4-a716-446655440201',
        username: 'Kael_Alvor',
        state: 'AUTHENTICATED' as const,
      },
    ],
    [
      'sid-player-2',
      {
        accountId: '550e8400-e29b-41d4-a716-446655440202',
        username: 'Elena_Porto',
        state: 'AUTHENTICATED' as const,
      },
    ],
  ]);

  const P1_CHAR_ID = '550e8400-e29b-41d4-a716-446655440301';
  const P2_CHAR_ID = '550e8400-e29b-41d4-a716-446655440302';
  const P1_APPEARANCE: CharacterAppearance = {
    bodyModel: 'male',
    skinTone: 'ochre',
    hairStyle: 'short',
    hairColor: 'obsidian',
    outfitStyle: 'vest',
    outfitColor: 'forest',
  };
  const P2_APPEARANCE: CharacterAppearance = {
    bodyModel: 'female',
    skinTone: 'sand',
    hairStyle: 'long',
    hairColor: 'copper',
    outfitStyle: 'cloak',
    outfitColor: 'slate',
  };
  const storedCharacters = [
    {
      id: P1_CHAR_ID,
      accountId: '550e8400-e29b-41d4-a716-446655440201',
      appearance: P1_APPEARANCE,
    },
    {
      id: P2_CHAR_ID,
      accountId: '550e8400-e29b-41d4-a716-446655440202',
      appearance: P2_APPEARANCE,
    },
  ];

  beforeAll(async () => {
    const redisMock = createWorldRedisMock();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: jest.fn(),
        $disconnect: jest.fn(),
        character: {
          findFirst: jest.fn(
            (args: { where?: { id?: string; accountId?: string } }) => {
              const found = storedCharacters.find((row) => {
                if (args.where?.id && row.id !== args.where.id) return false;
                return (
                  !args.where?.accountId ||
                  row.accountId === args.where.accountId
                );
              });
              return Promise.resolve(
                found ? { appearance: found.appearance } : null,
              );
            },
          ),
        },
      })
      .overrideProvider(RedisService)
      .useValue(redisMock)
      .overrideProvider(KafkaService)
      .useValue({
        onModuleInit: jest.fn(),
        onModuleDestroy: jest.fn(),
        describeCluster: jest.fn().mockResolvedValue(1),
        publish: jest.fn(),
        publishDlq: jest.fn(),
      })
      .overrideProvider(InfraProbesService)
      .useValue({
        checkAll: jest.fn().mockResolvedValue({}),
        onModuleDestroy: jest.fn(),
      })
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureApiApp(app);

    const sessionService = app.get(SessionService);
    jest
      .spyOn(sessionService, 'getSessionByRawSid')
      .mockImplementation((rawSid?: string) => {
        const account = rawSid ? accountsBySid.get(rawSid) : undefined;
        if (!account) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          sidHash: rawSid ?? '',
          accountId: account.accountId,
          username: account.username,
          role: 'PLAYER',
          familyId: account.accountId,
          state: account.state,
          mfaMethods: [],
          createdAt: new Date().toISOString(),
        });
      });

    await app.init();
    await app.listen(0, 'localhost');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind ephemeral HTTP/WebSocket test port.');
    }
    baseUrl = `http://localhost:${address.port}`;
  });

  afterEach(() => {
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated sockets and synchronizes two players entering, moving, and leaving', async () => {
    const anon = connectWorldClient(baseUrl);
    openSockets.push(anon);
    const authErr = await waitForEvent<Error>(anon, 'connect_error');
    expect(authErr.message).toBe('UNAUTHENTICATED');

    const p1 = connectWorldClient(baseUrl, 'sid-player-1');
    openSockets.push(p1);
    await waitForEvent<void>(p1, 'connect');

    const p1SpawnPromise = waitForEvent<WorldSpawn>(
      p1,
      WORLD_SYNC_SOCKET_EVENTS.SPAWN,
    );
    const p1SnapPromise = waitForEvent<WorldPresenceSnapshot>(
      p1,
      WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT,
    );
    p1.emit(WORLD_SYNC_SOCKET_EVENTS.JOIN, {
      mapId: DEFAULT_WORLD_MAP_ID,
      characterId: P1_CHAR_ID,
    });
    const [p1Spawn, p1Snap] = await Promise.all([
      p1SpawnPromise,
      p1SnapPromise,
    ]);
    expect(p1Spawn.mapId).toBe(DEFAULT_WORLD_MAP_ID);
    expect(p1Snap.avatars).toEqual([]);

    const p2 = connectWorldClient(baseUrl, 'sid-player-2');
    openSockets.push(p2);
    await waitForEvent<void>(p2, 'connect');

    const p1SeesP2Promise = waitForEvent<WorldAvatarState>(
      p1,
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE,
    );
    const p2SpawnPromise = waitForEvent<WorldSpawn>(
      p2,
      WORLD_SYNC_SOCKET_EVENTS.SPAWN,
    );
    const p2SnapPromise = waitForEvent<WorldPresenceSnapshot>(
      p2,
      WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT,
    );
    // Mesmo tentando referenciar o characterId de P1, o servidor devolve só a aparência de P2.
    p2.emit(WORLD_SYNC_SOCKET_EVENTS.JOIN, {
      mapId: DEFAULT_WORLD_MAP_ID,
      characterId: P1_CHAR_ID,
    });

    const [p1SeesP2, p2Spawn, p2Snap] = await Promise.all([
      p1SeesP2Promise,
      p2SpawnPromise,
      p2SnapPromise,
    ]);
    expect(p2Spawn.mapId).toBe(DEFAULT_WORLD_MAP_ID);
    expect(p2Snap.avatars.map((a) => a.username)).toEqual(['Kael_Alvor']);
    expect(p2Snap.avatars[0]?.appearance).toEqual(P1_APPEARANCE);
    expect(p1SeesP2.username).toBe('Elena_Porto');
    expect(p1SeesP2.appearance).toEqual(P2_APPEARANCE);

    const p1SeesAppearanceUpdate = waitForEvent<WorldAvatarAppearance>(
      p1,
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_APPEARANCE,
    );
    p2.emit(WORLD_SYNC_SOCKET_EVENTS.APPEARANCE_UPDATE, {
      mapId: DEFAULT_WORLD_MAP_ID,
      characterId: P2_CHAR_ID,
    });
    const appearanceUpdate = await p1SeesAppearanceUpdate;
    expect(appearanceUpdate).toEqual({
      accountId: '550e8400-e29b-41d4-a716-446655440202',
      mapId: DEFAULT_WORLD_MAP_ID,
      appearance: P2_APPEARANCE,
    });

    const p2ReceivesMove = waitForEvent<WorldAvatarState>(
      p2,
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE,
    );
    p1.emit(WORLD_SYNC_SOCKET_EVENTS.MOVE, {
      mapId: DEFAULT_WORLD_MAP_ID,
      seq: 1,
      position: {
        x: p1Spawn.position.x + STEP_ACCEPTED_AT_ANY_ELAPSED_M,
        y: p1Spawn.position.y,
        z: p1Spawn.position.z,
      },
      velocity: { x: 1.5, y: 0, z: 0 },
      yawRad: Math.PI / 2,
      locomotion: 'walk',
    });
    const moved = await p2ReceivesMove;
    expect(moved.username).toBe('Kael_Alvor');
    expect(moved.locomotion).toBe('walk');

    const correctionPromise = waitForEvent<WorldMoveCorrection>(
      p1,
      WORLD_SYNC_SOCKET_EVENTS.MOVE_CORRECTED,
    );
    p1.emit(WORLD_SYNC_SOCKET_EVENTS.MOVE, {
      mapId: DEFAULT_WORLD_MAP_ID,
      seq: 2,
      position: {
        x: p1Spawn.position.x + 150,
        y: p1Spawn.position.y,
        z: p1Spawn.position.z,
      },
      velocity: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      locomotion: 'run',
    });
    const correction = await correctionPromise;
    expect(correction.seq).toBe(2);

    const leftPromise = waitForEvent<WorldAvatarLeft>(
      p1,
      WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT,
    );
    p2.disconnect();
    const leftEvent = await leftPromise;
    expect(leftEvent.accountId).toBe('550e8400-e29b-41d4-a716-446655440202');
  });
});
