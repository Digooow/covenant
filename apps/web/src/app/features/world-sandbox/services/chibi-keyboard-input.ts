import type { ChibiInputState, DashAxis } from './chibi-locomotion.model';

export const DOUBLE_TAP_WINDOW_MS = 280;

const FORWARD_KEYS = new Set(['KeyW', 'ArrowUp']);
const BACKWARD_KEYS = new Set(['KeyS', 'ArrowDown']);
const LEFT_KEYS = new Set(['KeyA', 'ArrowLeft']);
const RIGHT_KEYS = new Set(['KeyD', 'ArrowRight']);
const RUN_KEYS = new Set(['ShiftLeft', 'ShiftRight']);
const JUMP_KEYS = new Set(['Space']);
const HANDLED_KEYS = new Set([
  ...FORWARD_KEYS,
  ...BACKWARD_KEYS,
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...RUN_KEYS,
  ...JUMP_KEYS,
]);

const DASH_BY_KEY = new Map<string, DashAxis>([
  ...[...FORWARD_KEYS].map((key): [string, DashAxis] => [key, { forward: 1, right: 0 }]),
  ...[...BACKWARD_KEYS].map((key): [string, DashAxis] => [key, { forward: -1, right: 0 }]),
  ...[...LEFT_KEYS].map((key): [string, DashAxis] => [key, { forward: 0, right: -1 }]),
  ...[...RIGHT_KEYS].map((key): [string, DashAxis] => [key, { forward: 0, right: 1 }]),
]);

function hasAnyKey(pressed: ReadonlySet<string>, keys: ReadonlySet<string>): boolean {
  for (const key of keys) if (pressed.has(key)) return true;
  return false;
}

export function isDoubleTap(previousMs: number | undefined, nowMs: number): boolean {
  return previousMs !== undefined && nowMs - previousMs <= DOUBLE_TAP_WINDOW_MS;
}

export interface KeyboardTapState {
  readonly superSprint: boolean;
  readonly dash: DashAxis | null;
}

export function createTapTracker() {
  const lastTapMs = new Map<string, number>();
  let superSprint = false;
  let dash: DashAxis | null = null;
  const groupOf = (code: string) =>
    RUN_KEYS.has(code) ? 'run' : JSON.stringify(DASH_BY_KEY.get(code));
  return {
    press: (code: string, nowMs: number) => {
      const group = groupOf(code);
      const doubled = isDoubleTap(lastTapMs.get(group), nowMs);
      lastTapMs.set(group, doubled ? Number.NEGATIVE_INFINITY : nowMs);
      if (!doubled) return;
      if (RUN_KEYS.has(code)) superSprint = true;
      else dash = DASH_BY_KEY.get(code) ?? null;
    },
    release: (pressed: ReadonlySet<string>) => {
      if (!hasAnyKey(pressed, RUN_KEYS)) superSprint = false;
    },
    consume: (): KeyboardTapState => {
      const state = { superSprint, dash };
      dash = null;
      return state;
    },
    reset: () => {
      lastTapMs.clear();
      superSprint = false;
      dash = null;
    },
  };
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function isActivatableControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && target.closest('button, a[href], [role="button"]') !== null
  );
}

function axis(
  pressed: ReadonlySet<string>,
  positive: ReadonlySet<string>,
  negative: ReadonlySet<string>,
): number {
  return (hasAnyKey(pressed, positive) ? 1 : 0) - (hasAnyKey(pressed, negative) ? 1 : 0);
}

const NO_TAPS: KeyboardTapState = { superSprint: false, dash: null };

export function readChibiInput(
  pressed: ReadonlySet<string>,
  jumpQueued: boolean,
  taps: KeyboardTapState = NO_TAPS,
): ChibiInputState {
  return {
    forward: axis(pressed, FORWARD_KEYS, BACKWARD_KEYS),
    right: axis(pressed, RIGHT_KEYS, LEFT_KEYS),
    run: hasAnyKey(pressed, RUN_KEYS),
    jump: jumpQueued,
    superSprint: taps.superSprint,
    dash: taps.dash,
  };
}

export interface ChibiKeyboardInput {
  readonly consume: () => ChibiInputState;
  readonly dispose: () => void;
}

/**
 * `isActive` desliga o teclado sem desmontar a cena: com o mundo minimizado
 * (rota estacionada), o canvas sai do DOM, mas o listener na `window` ficava
 * ativo e engolia WASD/setas/espaço (preventDefault) no resto do site.
 */
export function bindChibiKeyboardInput(
  target: Window = globalThis.window,
  isActive: () => boolean = () => true,
): ChibiKeyboardInput {
  const pressed = new Set<string>();
  const taps = createTapTracker();
  let jumpQueued = false;

  const onBlur = () => {
    pressed.clear();
    taps.reset();
    jumpQueued = false;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isActive()) {
      onBlur();
      return;
    }
    if (!HANDLED_KEYS.has(event.code) || isTypingTarget(event.target)) return;
    if (JUMP_KEYS.has(event.code) && isActivatableControl(event.target)) return;
    event.preventDefault();
    if (JUMP_KEYS.has(event.code) && !event.repeat) jumpQueued = true;
    if (!event.repeat && !JUMP_KEYS.has(event.code)) taps.press(event.code, event.timeStamp);
    pressed.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    pressed.delete(event.code);
    taps.release(pressed);
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', onBlur);

  return {
    consume: () => {
      const state = readChibiInput(pressed, jumpQueued, taps.consume());
      jumpQueued = false;
      return state;
    },
    dispose: () => {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', onBlur);
      pressed.clear();
    },
  };
}
