import { describe, expect, it } from 'vitest';
import {
  COMBAT_ARENA,
  type CombatAction,
  type CombatMatchState,
  CombatActionSchema,
  CombatMatchStateSchema,
} from '../schemas/combat.schemas';
import {
  COMBAT_HERO_ID,
  CombatRuleError,
  combatAttackableTargetIds,
  combatDamage,
  combatDistance,
  combatHero,
  combatReachableCells,
  createCombatMatch,
  resolveCombatTurn,
} from './combat-rules';

const MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';

function expectRuleError(run: () => unknown, code: CombatRuleError['code']): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(CombatRuleError);
    expect((error as CombatRuleError).code).toBe(code);
    return;
  }
  throw new Error(`esperava CombatRuleError ${code}`);
}

/** Jogada simples: ataca quem estiver no alcance, senão anda para o inimigo mais perto. */
function greedyAction(state: CombatMatchState): CombatAction {
  const [targetId] = combatAttackableTargetIds(state);
  if (targetId) return { type: 'attack', targetId };
  const hero = combatHero(state);
  const foes = state.units.filter((unit) => unit.side === 'foe' && unit.hp > 0);
  const nearest = (cell: { col: number; row: number }) =>
    Math.min(...foes.map((foe) => combatDistance(cell, foe.position)));
  const cells = combatReachableCells(state);
  const best = cells.reduce((a, b) => (nearest(b) < nearest(a) ? b : a), hero.position);
  return combatDistance(best, hero.position) === 0 ? { type: 'guard' } : { type: 'move', to: best };
}

function play(choose: (state: CombatMatchState) => CombatAction): CombatMatchState {
  let state = createCombatMatch(MATCH_ID);
  while (state.status === 'active') {
    state = resolveCombatTurn(state, choose(state));
  }
  return state;
}

describe('combat-rules (MEL-21)', () => {
  it('starts a valid match with the hero facing two foes', () => {
    const state = createCombatMatch(MATCH_ID);
    expect(CombatMatchStateSchema.parse(state)).toEqual(state);
    expect(combatHero(state).id).toBe(COMBAT_HERO_ID);
    expect(state.units.filter((unit) => unit.side === 'foe')).toHaveLength(2);
    expect(combatAttackableTargetIds(state)).toEqual([]);
  });

  it('lists reachable free cells within the hero move', () => {
    const cells = combatReachableCells(createCombatMatch(MATCH_ID));
    expect(cells).toContainEqual({ col: 2, row: 1 });
    expect(cells).not.toContainEqual({ col: 3, row: 1 });
    expect(cells.every((cell) => combatDistance(cell, { col: 0, row: 1 }) <= 2)).toBe(true);
  });

  it('halves damage against a guarding defender and never goes below 1', () => {
    const [hero, raider] = createCombatMatch(MATCH_ID).units;
    if (!hero || !raider) throw new Error('fixture');
    expect(combatDamage(hero, raider)).toBe(6);
    expect(combatDamage(raider, { ...hero, guarding: true })).toBe(2);
    expect(combatDamage({ ...raider, attack: 0 }, hero)).toBe(1);
  });

  it('moves the hero, then lets foes close in, without mutating the input', () => {
    const start = createCombatMatch(MATCH_ID);
    const snapshot = structuredClone(start);
    const next = resolveCombatTurn(start, { type: 'move', to: { col: 2, row: 1 } });
    expect(start).toEqual(snapshot);
    expect(combatHero(next).position).toEqual({ col: 2, row: 1 });
    expect(next.turn).toBe(2);
    expect(next.log.at(-1)?.text).toContain('se aproxima');
  });

  it('rejects illegal moves and attacks with a rule code', () => {
    const start = createCombatMatch(MATCH_ID);
    expectRuleError(
      () => resolveCombatTurn(start, { type: 'move', to: { col: 4, row: 1 } }),
      'CELL_OUT_OF_REACH',
    );
    expectRuleError(
      () => resolveCombatTurn(start, { type: 'move', to: { col: 0, row: 1 } }),
      'CELL_OCCUPIED',
    );
    expectRuleError(
      () => resolveCombatTurn(start, { type: 'attack', targetId: 'raider' }),
      'TARGET_OUT_OF_RANGE',
    );
    expectRuleError(
      () => resolveCombatTurn(start, { type: 'attack', targetId: COMBAT_HERO_ID }),
      'TARGET_INVALID',
    );
  });

  it('is winnable with simple play and every state stays schema-valid', () => {
    let state = createCombatMatch(MATCH_ID);
    while (state.status === 'active') {
      state = resolveCombatTurn(state, greedyAction(state));
      expect(CombatMatchStateSchema.safeParse(state).success).toBe(true);
    }
    expect(state.status).toBe('victory');
    expect(state.log.length).toBeLessThanOrEqual(COMBAT_ARENA.LOG_LIMIT);
    expect(() => resolveCombatTurn(state, { type: 'guard' })).toThrow(CombatRuleError);
  });

  it('ends in defeat when the hero only guards', () => {
    const finished = play(() => ({ type: 'guard' }));
    expect(finished.status).toBe('defeat');
    expect(combatReachableCells(finished)).toEqual([]);
  });

  it('accepts only strict action payloads', () => {
    expect(CombatActionSchema.safeParse({ type: 'guard' }).success).toBe(true);
    expect(CombatActionSchema.safeParse({ type: 'guard', damage: 99 }).success).toBe(false);
    expect(
      CombatActionSchema.safeParse({ type: 'move', to: { col: COMBAT_ARENA.COLUMNS, row: 0 } })
        .success,
    ).toBe(false);
  });
});
