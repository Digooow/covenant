import { describe, expect, it, vi } from 'vitest';
import { SECONDARY_MOUSE_BUTTON, bindCanvasSecondaryClick } from './canvas-pointer.util';

function lockedPointerEvent(type: string, movementX = 0): Event {
  const event = new MouseEvent(type, {
    button: SECONDARY_MOUSE_BUTTON,
    clientX: 200,
    clientY: 150,
    bubbles: true,
  });
  Object.defineProperties(event, {
    pointerId: { value: 3 },
    pointerType: { value: 'mouse' },
    movementX: { value: movementX },
    movementY: { value: 0 },
  });
  return event;
}

function clickAfterLockedMoves(movements: readonly number[]): number {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const onSecondaryClick = vi.fn();
  const unbind = bindCanvasSecondaryClick({ canvas, onSecondaryClick });

  canvas.dispatchEvent(lockedPointerEvent('pointerdown'));
  movements.forEach((px) => canvas.dispatchEvent(lockedPointerEvent('pointermove', px)));
  canvas.dispatchEvent(lockedPointerEvent('pointerup'));

  unbind();
  canvas.remove();
  return onSecondaryClick.mock.calls.length;
}

describe('bindCanvasSecondaryClick com pointer lock', () => {
  it('não trata como clique o arraste em que clientX/Y não mudam', () => {
    expect(clickAfterLockedMoves([3, -3, 3])).toBe(0);
  });

  it('mantém o clique com tremor pequeno, somado uma vez por evento', () => {
    expect(clickAfterLockedMoves([2, -2])).toBe(1);
  });
});
