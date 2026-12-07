import type { ChibiInputState } from './chibi-locomotion.model';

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
  const has = (keys: ReadonlySet<string>) => [...keys].some((key) => pressed.has(key));
  return (has(positive) ? 1 : 0) - (has(negative) ? 1 : 0);
}

export function readChibiInput(pressed: ReadonlySet<string>, jumpQueued: boolean): ChibiInputState {
  return {
    forward: axis(pressed, FORWARD_KEYS, BACKWARD_KEYS),
    right: axis(pressed, RIGHT_KEYS, LEFT_KEYS),
    run: [...RUN_KEYS].some((key) => pressed.has(key)),
    jump: jumpQueued,
  };
}

export interface ChibiKeyboardInput {
  readonly consume: () => ChibiInputState;
  readonly dispose: () => void;
}

export function bindChibiKeyboardInput(target: Window = globalThis.window): ChibiKeyboardInput {
  const pressed = new Set<string>();
  let jumpQueued = false;

  const onKeyDown = (event: KeyboardEvent) => {
    if (!HANDLED_KEYS.has(event.code) || isTypingTarget(event.target)) return;
    if (JUMP_KEYS.has(event.code) && isActivatableControl(event.target)) return;
    event.preventDefault();
    if (JUMP_KEYS.has(event.code) && !event.repeat) jumpQueued = true;
    pressed.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    pressed.delete(event.code);
  };
  const onBlur = () => {
    pressed.clear();
    jumpQueued = false;
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', onBlur);

  return {
    consume: () => {
      const state = readChibiInput(pressed, jumpQueued);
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
