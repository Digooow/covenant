import {
  COMBAT_ARENA,
  type CombatAction,
  type CombatLogEntry,
  type CombatMatchState,
  type CombatPosition,
  type CombatUnit,
} from '../schemas/combat.schemas';

export type CombatRuleErrorCode =
  | 'MATCH_FINISHED'
  | 'CELL_OUT_OF_REACH'
  | 'CELL_OCCUPIED'
  | 'TARGET_INVALID'
  | 'TARGET_OUT_OF_RANGE';

/** Ação recusada pelas regras; o servidor devolve o código ao cliente. */
export class CombatRuleError extends Error {
  constructor(
    readonly code: CombatRuleErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CombatRuleError';
  }
}

export const COMBAT_HERO_ID = 'hero';

const STARTING_UNITS: readonly CombatUnit[] = [
  {
    id: COMBAT_HERO_ID,
    name: 'Vanguarda do Pacto',
    side: 'hero',
    hp: 34,
    maxHp: 34,
    attack: 8,
    defense: 3,
    range: 1,
    move: 2,
    guarding: false,
    position: { col: 0, row: 1 },
  },
  {
    id: 'raider',
    name: 'Saqueador da Bruma',
    side: 'foe',
    hp: 14,
    maxHp: 14,
    attack: 6,
    defense: 2,
    range: 1,
    move: 2,
    guarding: false,
    position: { col: 5, row: 1 },
  },
  {
    id: 'archer',
    name: 'Arqueira do Pântano',
    side: 'foe',
    hp: 10,
    maxHp: 10,
    attack: 5,
    defense: 1,
    range: 3,
    move: 1,
    guarding: false,
    position: { col: 5, row: 3 },
  },
];

export function combatDistance(a: CombatPosition, b: CombatPosition): number {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

export function createCombatMatch(matchId: string): CombatMatchState {
  return {
    matchId,
    turn: 1,
    status: 'active',
    units: STARTING_UNITS.map((unit) => ({ ...unit, position: { ...unit.position } })),
    log: [{ turn: 1, text: 'A batalha começa na Cidadela do Pacto.' }],
  };
}

export function combatHero(state: CombatMatchState): CombatUnit {
  const hero = state.units.find((unit) => unit.side === 'hero');
  if (!hero) {
    throw new CombatRuleError('TARGET_INVALID', 'A batalha não tem herói.');
  }
  return hero;
}

function isAlive(unit: CombatUnit): boolean {
  return unit.hp > 0;
}

function isInsideArena(cell: CombatPosition): boolean {
  return (
    cell.col >= 0 &&
    cell.col < COMBAT_ARENA.COLUMNS &&
    cell.row >= 0 &&
    cell.row < COMBAT_ARENA.ROWS
  );
}

function isOccupied(units: readonly CombatUnit[], cell: CombatPosition, ignoreId: string): boolean {
  return units.some(
    (unit) => unit.id !== ignoreId && isAlive(unit) && combatDistance(unit.position, cell) === 0,
  );
}

function cellsWithin(units: readonly CombatUnit[], mover: CombatUnit): CombatPosition[] {
  const cells: CombatPosition[] = [];
  for (let row = 0; row < COMBAT_ARENA.ROWS; row += 1) {
    for (let col = 0; col < COMBAT_ARENA.COLUMNS; col += 1) {
      const cell = { col, row };
      const steps = combatDistance(mover.position, cell);
      if (steps > 0 && steps <= mover.move && !isOccupied(units, cell, mover.id)) {
        cells.push(cell);
      }
    }
  }
  return cells;
}

/** Casas livres para onde o herói pode andar neste turno (ordem: linha, coluna). */
export function combatReachableCells(state: CombatMatchState): CombatPosition[] {
  return state.status === 'active' ? cellsWithin(state.units, combatHero(state)) : [];
}

/** Inimigos vivos dentro do alcance do herói. */
export function combatAttackableTargetIds(state: CombatMatchState): string[] {
  if (state.status !== 'active') return [];
  const hero = combatHero(state);
  return state.units
    .filter(
      (unit) =>
        unit.side === 'foe' &&
        isAlive(unit) &&
        combatDistance(unit.position, hero.position) <= hero.range,
    )
    .map((unit) => unit.id);
}

/** Dano mínimo de 1; defender em guarda corta o dano pela metade (arredondado para cima). */
export function combatDamage(attacker: CombatUnit, defender: CombatUnit): number {
  const base = Math.max(1, attacker.attack - defender.defense);
  return defender.guarding ? Math.max(1, Math.ceil(base / 2)) : base;
}

function replaceUnit(units: readonly CombatUnit[], next: CombatUnit): CombatUnit[] {
  return units.map((unit) => (unit.id === next.id ? next : unit));
}

function strike(units: readonly CombatUnit[], attacker: CombatUnit, defender: CombatUnit) {
  const damage = combatDamage(attacker, defender);
  const hp = Math.max(0, defender.hp - damage);
  const fell = hp === 0 ? ` ${defender.name} caiu.` : '';
  return {
    units: replaceUnit(units, { ...defender, hp }),
    text: `${attacker.name} atinge ${defender.name} (${damage} de dano).${fell}`,
  };
}

function applyHeroAction(state: CombatMatchState, action: CombatAction) {
  const hero = { ...combatHero(state), guarding: action.type === 'guard' };
  const units = replaceUnit(state.units, hero);
  if (action.type === 'guard') {
    return { units, text: `${hero.name} ergue a guarda.` };
  }
  if (action.type === 'move') {
    if (!isInsideArena(action.to) || combatDistance(hero.position, action.to) > hero.move) {
      throw new CombatRuleError('CELL_OUT_OF_REACH', 'Essa casa está longe demais.');
    }
    if (combatDistance(hero.position, action.to) === 0 || isOccupied(units, action.to, hero.id)) {
      throw new CombatRuleError('CELL_OCCUPIED', 'Essa casa não está livre.');
    }
    return {
      units: replaceUnit(units, { ...hero, position: { ...action.to } }),
      text: `${hero.name} avança para a casa ${action.to.col + 1}-${action.to.row + 1}.`,
    };
  }
  const target = units.find((unit) => unit.id === action.targetId);
  if (target?.side !== 'foe' || !isAlive(target)) {
    throw new CombatRuleError('TARGET_INVALID', 'Esse alvo não pode ser atacado.');
  }
  if (combatDistance(hero.position, target.position) > hero.range) {
    throw new CombatRuleError('TARGET_OUT_OF_RANGE', 'O alvo está fora do alcance.');
  }
  return strike(units, hero, target);
}

/** Passo do inimigo: a casa livre que mais encurta a distância até o herói. */
function closestStep(units: readonly CombatUnit[], foe: CombatUnit, hero: CombatUnit) {
  let best: CombatPosition | null = null;
  let bestDistance = combatDistance(foe.position, hero.position);
  for (const cell of cellsWithin(units, foe)) {
    const distance = combatDistance(cell, hero.position);
    if (distance > 0 && distance < bestDistance) {
      best = cell;
      bestDistance = distance;
    }
  }
  return best;
}

function runFoeTurns(units: CombatUnit[], heroId: string) {
  let current = units;
  const texts: string[] = [];
  for (const foeId of current.filter((u) => u.side === 'foe').map((u) => u.id)) {
    const foe = current.find((unit) => unit.id === foeId);
    const hero = current.find((unit) => unit.id === heroId);
    if (!foe || !hero || !isAlive(foe) || !isAlive(hero)) continue;
    if (combatDistance(foe.position, hero.position) <= foe.range) {
      const hit = strike(current, foe, hero);
      current = hit.units;
      texts.push(hit.text);
      continue;
    }
    const step = closestStep(current, foe, hero);
    if (step) {
      current = replaceUnit(current, { ...foe, position: step });
      texts.push(`${foe.name} se aproxima.`);
    }
  }
  return { units: current, texts };
}

function outcome(units: readonly CombatUnit[], nextTurn: number) {
  if (!units.some((unit) => unit.side === 'foe' && isAlive(unit))) {
    return { status: 'victory' as const, text: 'Vitória! A arena é sua.' };
  }
  if (!units.some((unit) => unit.side === 'hero' && isAlive(unit))) {
    return { status: 'defeat' as const, text: 'Derrota. A Vanguarda tombou.' };
  }
  if (nextTurn > COMBAT_ARENA.TURN_LIMIT) {
    return { status: 'defeat' as const, text: 'O tempo da arena acabou.' };
  }
  return { status: 'active' as const, text: null };
}

/**
 * Resolve um turno inteiro: a ação do herói e, se a batalha seguir, a resposta
 * determinística de cada inimigo. Não muta o estado recebido.
 */
export function resolveCombatTurn(state: CombatMatchState, action: CombatAction): CombatMatchState {
  if (state.status !== 'active') {
    throw new CombatRuleError('MATCH_FINISHED', 'Esta batalha já terminou.');
  }
  const heroMove = applyHeroAction(state, action);
  const texts = [heroMove.text];
  let units = heroMove.units;
  if (units.some((unit) => unit.side === 'foe' && isAlive(unit))) {
    const foes = runFoeTurns(units, COMBAT_HERO_ID);
    units = foes.units;
    texts.push(...foes.texts);
  }
  const nextTurn = state.turn + 1;
  const result = outcome(units, nextTurn);
  if (result.text) texts.push(result.text);
  const entries: CombatLogEntry[] = texts.map((text) => ({ turn: state.turn, text }));
  return {
    matchId: state.matchId,
    turn: result.status === 'active' ? nextTurn : state.turn,
    status: result.status,
    units,
    log: [...state.log, ...entries].slice(-COMBAT_ARENA.LOG_LIMIT),
  };
}
