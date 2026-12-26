import {
  COMBAT_REALTIME,
  COMBAT_SOCKET_EVENTS,
  type CharacterAttributes,
  WORLD_COMBAT_DEFAULT_SKILL_ID,
  getWorldMapLayout,
  worldSpawnPosition,
} from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { PrismaService } from '../../infra/prisma.service';
import type { WorldCombatLeaseStore } from './world-combat-lease.store';
import { WorldCombatSimulationService } from './world-combat-simulation.service';
import type {
  CombatCreatureRuntime,
  CombatEventEmitter,
  CombatPlayerRuntime,
} from './world-combat.types';

const BASE_ATTRS: CharacterAttributes = {
  physique: 5,
  dexterity: 5,
  stamina: 5,
  magic: 5,
  perception: 5,
  willpower: 5,
  handling: 5,
};

const PLAYER_A = '550e8400-e29b-41d4-a716-446655440001';
const PLAYER_B = '550e8400-e29b-41d4-a716-446655440002';
const CHAR_A = '660e8400-e29b-41d4-a716-446655440001';
const CHAR_B = '660e8400-e29b-41d4-a716-446655440002';

function createHarness() {
  const leases = {
    acquire: jest
      .fn<Promise<boolean>, [string, string, number?]>()
      .mockResolvedValue(true),
    renew: jest
      .fn<Promise<boolean>, [string, string, number?]>()
      .mockResolvedValue(true),
    release: jest
      .fn<Promise<boolean>, [string, string]>()
      .mockResolvedValue(true),
  } satisfies Pick<WorldCombatLeaseStore, 'acquire' | 'renew' | 'release'>;

  const tx = {
    character: { update: jest.fn().mockResolvedValue({ id: CHAR_A }) },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const prisma = {
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<void>) => fn(tx)),
  };
  const logger = { emitEvent: jest.fn() } satisfies Pick<
    StructuredLoggerService,
    'emitEvent'
  >;
  const emitter: jest.Mocked<CombatEventEmitter> = {
    toRegion: jest.fn(),
    toPlayer: jest.fn(),
  };

  const service = new WorldCombatSimulationService(
    leases as unknown as WorldCombatLeaseStore,
    prisma as unknown as PrismaService,
    logger as unknown as StructuredLoggerService,
  );
  service.setEmitter(emitter);
  service.setCritRollProvider(() => 0.99);
  return { service, leases, tx, logger, emitter };
}

function mustPlayer(
  service: WorldCombatSimulationService,
  accountId: string,
): CombatPlayerRuntime {
  const player = service.getPlayer(accountId);
  if (!player) throw new Error(`Expected player ${accountId}`);
  return player;
}

function mustFirstMob(
  service: WorldCombatSimulationService,
  regionKey: string,
): CombatCreatureRuntime {
  const region = service.getRegion('atlas', regionKey);
  const mob = region?.creatures.values().next().value;
  if (!mob) throw new Error(`Expected creature in region ${regionKey}`);
  return mob;
}

describe('WorldCombatSimulationService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('mantém o laço desligado sem jogadores e desliga ao sair em estado livre', async () => {
    jest.useFakeTimers();
    const { service, leases } = createHarness();
    expect(service.isLoopRunning()).toBe(false);

    const spawn = worldSpawnPosition(getWorldMapLayout('atlas'));
    await service.registerPlayer({
      accountId: PLAYER_A,
      socketId: 'sock-a',
      characterId: CHAR_A,
      mapId: 'atlas',
      position: spawn,
      attributes: BASE_ATTRS,
      hpCurrent: 160,
      hpMax: 160,
      staminaCurrent: 125,
      staminaMax: 125,
      nowMs: 1_000,
    });
    expect(leases.acquire).toHaveBeenCalledTimes(1);
    expect(service.isLoopRunning()).toBe(true);

    service.markPlayerDisconnected(PLAYER_A, 1_100);
    expect(service.isLoopRunning()).toBe(false);
    service.onModuleDestroy();
  });

  it('atrai criaturas a até 12 m e telegrafa 500 ms antes de aplicar dano', async () => {
    jest.useFakeTimers();
    const { service, emitter } = createHarness();
    const spawn = worldSpawnPosition(getWorldMapLayout('atlas'));
    await service.registerPlayer({
      accountId: PLAYER_A,
      socketId: 'sock-a',
      characterId: CHAR_A,
      mapId: 'atlas',
      position: spawn,
      attributes: BASE_ATTRS,
      hpCurrent: 160,
      hpMax: 160,
      staminaCurrent: 125,
      staminaMax: 125,
      nowMs: 1_000,
    });
    const player = mustPlayer(service, PLAYER_A);
    const mob = mustFirstMob(service, player.regionKey);

    // Dentro da praça: não sofre aggro nem telegrafia.
    service.tick(1_500);
    expect(
      emitter.toRegion.mock.calls.find(
        (call) => call[2] === COMBAT_SOCKET_EVENTS.TELEGRAPH,
      ),
    ).toBeUndefined();

    // Aproxima-se da criatura fora da praça -> inicia telegrafia de 500 ms.
    player.position = {
      x: mob.homePosition.x + 1.4,
      y: mob.homePosition.y,
      z: mob.homePosition.z,
    };
    service.tick(2_000);
    expect(
      emitter.toRegion.mock.calls.find(
        (call) => call[2] === COMBAT_SOCKET_EVENTS.TELEGRAPH,
      ),
    ).toBeDefined();

    // Antes dos 500 ms não há dano; aos 500 ms acerta 12 (14 - 2).
    service.tick(2_400);
    expect(player.hpCurrent).toBe(160);
    service.tick(2_500);
    expect(player.hpCurrent).toBe(148);
    service.onModuleDestroy();
  });

  it('aplica guarda (metade para cima, dreno de stamina) e esquiva com i-frames', async () => {
    jest.useFakeTimers();
    const { service } = createHarness();
    const spawn = worldSpawnPosition(getWorldMapLayout('atlas'));
    await service.registerPlayer({
      accountId: PLAYER_A,
      socketId: 'sock-a',
      characterId: CHAR_A,
      mapId: 'atlas',
      position: spawn,
      attributes: BASE_ATTRS,
      hpCurrent: 160,
      hpMax: 160,
      staminaCurrent: 125,
      staminaMax: 125,
      nowMs: 1_000,
    });
    const player = mustPlayer(service, PLAYER_A);
    const mob = mustFirstMob(service, player.regionKey);
    player.position = {
      x: mob.homePosition.x + 1,
      y: mob.homePosition.y,
      z: mob.homePosition.z,
    };

    expect(service.handleGuard(PLAYER_A, { active: true }, 1_100).ok).toBe(
      true,
    );
    service.tick(2_000);
    service.tick(2_500);
    expect(player.hpCurrent).toBe(154);
    expect(player.staminaCurrent).toBeLessThan(125);

    player.guarding = false;
    service.tick(4_500);
    const hpBeforeDodge = player.hpCurrent;
    expect(service.handleDodge(PLAYER_A, { dirX: 1, dirZ: 0 }, 4_800).ok).toBe(
      true,
    );
    service.tick(5_000);
    expect(player.hpCurrent).toBe(hpBeforeDodge);
    service.onModuleDestroy();
  });

  it('recusa ataque fora do alcance, em recarga, voo livre, alvo desconhecido ou região errada', async () => {
    jest.useFakeTimers();
    const { service } = createHarness();
    const spawn = worldSpawnPosition(getWorldMapLayout('atlas'));
    await service.registerPlayer({
      accountId: PLAYER_A,
      socketId: 'sock-a',
      characterId: CHAR_A,
      mapId: 'atlas',
      position: spawn,
      attributes: BASE_ATTRS,
      hpCurrent: 160,
      hpMax: 160,
      staminaCurrent: 125,
      staminaMax: 125,
      nowMs: 1_000,
    });
    const player = mustPlayer(service, PLAYER_A);
    const mob = mustFirstMob(service, player.regionKey);

    expect(
      service.handleAttack(PLAYER_A, { targetId: mob.creatureId }, 1_100).error
        ?.code,
    ).toBe('safe_zone');

    player.position = {
      x: mob.homePosition.x + 10,
      y: mob.homePosition.y,
      z: mob.homePosition.z,
    };
    expect(
      service.handleAttack(PLAYER_A, { targetId: mob.creatureId }, 1_200).error
        ?.code,
    ).toBe('out_of_range');
    expect(
      service.handleAttack(PLAYER_A, { targetId: 'mob:9:9:0:0' }, 1_200).error
        ?.code,
    ).toBe('unknown_target');

    player.freeFlight = true;
    expect(
      service.handleAttack(PLAYER_A, { targetId: mob.creatureId }, 1_200).error
        ?.code,
    ).toBe('free_flight');
    player.freeFlight = false;

    const originalRegion = player.regionKey;
    player.regionKey = '99:99';
    expect(
      service.handleAttack(PLAYER_A, { targetId: mob.creatureId }, 1_200).error
        ?.code,
    ).toBe('wrong_region');
    player.regionKey = originalRegion;

    player.position = {
      x: mob.homePosition.x,
      y: mob.homePosition.y,
      z: mob.homePosition.z - 1.2,
    };
    expect(
      service.handleAttack(
        PLAYER_A,
        { targetId: mob.creatureId, yawRad: 0 },
        1_500,
      ).ok,
    ).toBe(true);
    expect(
      service.handleAttack(
        PLAYER_A,
        { targetId: mob.creatureId, yawRad: 0 },
        1_600,
      ).error?.code,
    ).toBe('cooldown');
    service.onModuleDestroy();
  });

  it('abate criatura uma única vez, concede XP a todos os contribuidores, mantém linger e ressuscita em 3 s', async () => {
    jest.useFakeTimers();
    const { service, tx, emitter } = createHarness();
    const spawn = worldSpawnPosition(getWorldMapLayout('atlas'));
    await service.registerPlayer({
      accountId: PLAYER_A,
      socketId: 'sock-a',
      characterId: CHAR_A,
      mapId: 'atlas',
      position: spawn,
      attributes: { ...BASE_ATTRS, physique: 40 },
      weaponPower: 10,
      hpCurrent: 160,
      hpMax: 160,
      staminaCurrent: 125,
      staminaMax: 125,
      nowMs: 1_000,
    });
    await service.registerPlayer({
      accountId: PLAYER_B,
      socketId: 'sock-b',
      characterId: CHAR_B,
      mapId: 'atlas',
      position: spawn,
      attributes: BASE_ATTRS,
      weaponPower: 10,
      hpCurrent: 160,
      hpMax: 160,
      staminaCurrent: 125,
      staminaMax: 125,
      nowMs: 1_000,
    });
    const pA = mustPlayer(service, PLAYER_A);
    const pB = mustPlayer(service, PLAYER_B);
    const creature = mustFirstMob(service, pA.regionKey);

    pA.position = {
      x: creature.position.x,
      y: creature.position.y,
      z: creature.position.z - 1,
    };
    pB.position = { ...pA.position };

    expect(
      service.handleAttack(
        PLAYER_B,
        { targetId: creature.creatureId, yawRad: 0 },
        2_000,
      ).ok,
    ).toBe(true);
    expect(
      service.handleAttack(
        PLAYER_A,
        { targetId: creature.creatureId, yawRad: 0 },
        2_100,
      ).ok,
    ).toBe(true);
    expect(creature.status).toBe('dead');

    await Promise.resolve();
    await Promise.resolve();
    expect(
      pA.skills.get(WORLD_COMBAT_DEFAULT_SKILL_ID)?.xp ?? 0,
    ).toBeGreaterThan(0);
    expect(
      pB.skills.get(WORLD_COMBAT_DEFAULT_SKILL_ID)?.xp ?? 0,
    ).toBeGreaterThan(0);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);

    pA.state = 'downed';
    pA.hpCurrent = 0;
    pA.downedUntilMs = 5_000;
    service.tick(8_000);
    expect(pA.state).toBe('free');
    expect(pA.hpCurrent).toBe(
      Math.round(pA.hpMax * COMBAT_REALTIME.RESPAWN_HP_RATIO),
    );
    expect(emitter.toRegion).toHaveBeenCalledWith(
      'atlas',
      expect.any(String),
      COMBAT_SOCKET_EVENTS.RESPAWNED,
      expect.objectContaining({ accountId: PLAYER_A, hpCurrent: 80 }),
    );

    // Desconexão em combate mantém o personagem no mundo por 10 s.
    pB.state = 'combat';
    service.markPlayerDisconnected(PLAYER_B, 9_000);
    service.tick(18_999);
    expect(service.getPlayer(PLAYER_B)).toBeDefined();
    service.tick(19_000);
    expect(service.getPlayer(PLAYER_B)).toBeUndefined();
    service.onModuleDestroy();
  });
});
