import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { type CombatMatchState, createCombatMatch } from '@covenant/shared';
import type { CombatMatchStore } from './combat-match.store';
import { CombatService } from './combat.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';

function createStoreMock() {
  return {
    load: jest.fn<Promise<CombatMatchState | null>, [string]>(),
    save: jest
      .fn<Promise<void>, [string, CombatMatchState]>()
      .mockResolvedValue(undefined),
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
    store.load.mockResolvedValue(null);
    await expect(service.getCurrentMatch(ACCOUNT_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('resolves the turn on the server and persists the result', async () => {
    store.load.mockResolvedValue(createCombatMatch(MATCH_ID));
    const next = await service.submitAction(ACCOUNT_ID, {
      type: 'move',
      to: { col: 2, row: 1 },
    });
    expect(next.turn).toBe(2);
    expect(next.units.find((unit) => unit.side === 'hero')?.position).toEqual({
      col: 2,
      row: 1,
    });
    expect(store.save).toHaveBeenCalledWith(ACCOUNT_ID, next);
  });

  it('maps rule violations to 422 and finished matches to 409 without saving', async () => {
    store.load.mockResolvedValue(createCombatMatch(MATCH_ID));
    await expect(
      service.submitAction(ACCOUNT_ID, { type: 'attack', targetId: 'raider' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    store.load.mockResolvedValue({
      ...createCombatMatch(MATCH_ID),
      status: 'victory',
    });
    await expect(
      service.submitAction(ACCOUNT_ID, { type: 'guard' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(store.save).not.toHaveBeenCalled();
  });

  it('rethrows unexpected errors untouched', async () => {
    const broken = {
      ...createCombatMatch(MATCH_ID),
      units: null,
    } as unknown as CombatMatchState;
    store.load.mockResolvedValue(broken);
    await expect(
      service.submitAction(ACCOUNT_ID, { type: 'guard' }),
    ).rejects.toBeInstanceOf(TypeError);
  });
});
