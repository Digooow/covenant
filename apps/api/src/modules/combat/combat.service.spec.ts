import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { type CombatMatchState, createCombatMatch } from '@covenant/shared';
import type { RedisService } from '../../infra/redis.service';
import { CombatMatchStore } from './combat-match.store';
import { COMBAT_TURN_CONFLICT_MESSAGE, CombatService } from './combat.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';

const MOVE_ACTION = { type: 'move', to: { col: 2, row: 1 } } as const;

function snapshotOf(state: CombatMatchState) {
  return { state, revision: JSON.stringify(state) };
}

function createStoreMock() {
  return {
    loadSnapshot: jest.fn<
      Promise<ReturnType<typeof snapshotOf> | null>,
      [string]
    >(),
    save: jest
      .fn<Promise<void>, [string, CombatMatchState]>()
      .mockResolvedValue(undefined),
    replaceIfUnchanged: jest
      .fn<Promise<boolean>, [string, string, CombatMatchState]>()
      .mockResolvedValue(true),
  };
}

/** Redis em memória que executa o compare-and-set do script de verdade. */
function createCasRedisFake() {
  const values = new Map<string, string>();
  return {
    values,
    getString: jest.fn((key: string) =>
      Promise.resolve(values.get(key) ?? null),
    ),
    setStringEx: jest.fn((key: string, _ttl: number, value: string) => {
      values.set(key, value);
      return Promise.resolve();
    }),
    evalScript: jest.fn(
      (
        _operation: string,
        _script: string,
        keys: readonly string[],
        args: readonly string[],
      ) => {
        const [key] = keys;
        const [expected, next] = args;
        if (key === undefined || next === undefined) {
          return Promise.resolve(0);
        }
        if (values.get(key) !== expected) return Promise.resolve(0);
        values.set(key, next);
        return Promise.resolve(1);
      },
    ),
  };
}

describe('CombatService', () => {
  let store: ReturnType<typeof createStoreMock>;
  let service: CombatService;

  beforeEach(() => {
    store = createStoreMock();
    service = new CombatService(store as unknown as CombatMatchStore);
  });

  it('starts a fresh match with a new id and stores it for the account', async () => {
    const state = await service.startMatch(ACCOUNT_ID);
    expect(state.status).toBe('active');
    expect(state.matchId).toMatch(/^[0-9a-f-]{36}$/);
    expect(store.save).toHaveBeenCalledWith(ACCOUNT_ID, state);
  });

  it('returns 404 when the account has no match in progress', async () => {
    store.loadSnapshot.mockResolvedValue(null);
    await expect(service.getCurrentMatch(ACCOUNT_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('resolves the turn on the server and persists the result', async () => {
    const current = createCombatMatch(MATCH_ID);
    store.loadSnapshot.mockResolvedValue(snapshotOf(current));
    const next = await service.submitAction(ACCOUNT_ID, MOVE_ACTION);
    expect(next.turn).toBe(2);
    expect(next.units.find((unit) => unit.side === 'hero')?.position).toEqual({
      col: 2,
      row: 1,
    });
    expect(store.replaceIfUnchanged).toHaveBeenCalledWith(
      ACCOUNT_ID,
      JSON.stringify(current),
      next,
    );
  });

  it('answers 409 when another action saved the turn first', async () => {
    store.loadSnapshot.mockResolvedValue(
      snapshotOf(createCombatMatch(MATCH_ID)),
    );
    store.replaceIfUnchanged.mockResolvedValueOnce(false);
    await expect(service.submitAction(ACCOUNT_ID, MOVE_ACTION)).rejects.toThrow(
      new ConflictException(COMBAT_TURN_CONFLICT_MESSAGE),
    );
  });

  it('maps rule violations to 422 and finished matches to 409 without saving', async () => {
    store.loadSnapshot.mockResolvedValue(
      snapshotOf(createCombatMatch(MATCH_ID)),
    );
    await expect(
      service.submitAction(ACCOUNT_ID, { type: 'attack', targetId: 'raider' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    store.loadSnapshot.mockResolvedValue(
      snapshotOf({ ...createCombatMatch(MATCH_ID), status: 'victory' }),
    );
    await expect(
      service.submitAction(ACCOUNT_ID, { type: 'guard' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(store.replaceIfUnchanged).not.toHaveBeenCalled();
  });

  it('rethrows unexpected errors untouched', async () => {
    const broken = {
      ...createCombatMatch(MATCH_ID),
      units: null,
    } as unknown as CombatMatchState;
    store.loadSnapshot.mockResolvedValue({ state: broken, revision: '{}' });
    await expect(
      service.submitAction(ACCOUNT_ID, { type: 'guard' }),
    ).rejects.toBeInstanceOf(TypeError);
  });
});

describe('CombatService concurrency', () => {
  it('lets only one of two simultaneous actions write the turn', async () => {
    const redis = createCasRedisFake();
    const service = new CombatService(
      new CombatMatchStore(redis as unknown as RedisService),
    );
    await service.startMatch(ACCOUNT_ID);

    const results = await Promise.allSettled([
      service.submitAction(ACCOUNT_ID, MOVE_ACTION),
      service.submitAction(ACCOUNT_ID, { type: 'guard' }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      rejected[0]?.status === 'rejected' ? rejected[0].reason : null,
    ).toBeInstanceOf(ConflictException);

    const stored = await service.getCurrentMatch(ACCOUNT_ID);
    expect(stored.turn).toBe(2);
    expect(stored).toEqual(
      fulfilled[0]?.status === 'fulfilled' ? fulfilled[0].value : null,
    );
  });
});
