import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SECONDARY_MULTI_CLICK_MS,
  SECONDARY_MOUSE_BUTTON,
  bindCanvasSecondaryClick,
} from './canvas-pointer.util';

function lockedPointerEvent(type: string, movementX = 0, timeStamp?: number): Event {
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
    ...(timeStamp === undefined ? {} : { timeStamp: { value: timeStamp } }),
  });
  return event;
}

function dispatchClick(
  canvas: HTMLCanvasElement,
  timeStamp: number,
  movements: readonly number[] = [],
): void {
  canvas.dispatchEvent(lockedPointerEvent('pointerdown', 0, timeStamp));
  movements.forEach((px) => canvas.dispatchEvent(lockedPointerEvent('pointermove', px, timeStamp)));
  canvas.dispatchEvent(lockedPointerEvent('pointerup', 0, timeStamp));
}

function clickAfterLockedMoves(movements: readonly number[]): number {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const onSecondaryClick = vi.fn();
  const unbind = bindCanvasSecondaryClick({ canvas, onSecondaryClick });

  dispatchClick(canvas, 100, movements);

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

  it('dispara apenas ao completar requiredClicks dentro da janela de tempo', () => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const onSecondaryClick = vi.fn();
    const unbind = bindCanvasSecondaryClick({
      canvas,
      requiredClicks: 2,
      onSecondaryClick,
    });

    dispatchClick(canvas, 0);
    expect(onSecondaryClick).not.toHaveBeenCalled();

    dispatchClick(canvas, DEFAULT_SECONDARY_MULTI_CLICK_MS + 10);
    expect(onSecondaryClick).not.toHaveBeenCalled();

    dispatchClick(canvas, DEFAULT_SECONDARY_MULTI_CLICK_MS + 150);
    expect(onSecondaryClick).toHaveBeenCalledTimes(1);

    dispatchClick(canvas, DEFAULT_SECONDARY_MULTI_CLICK_MS + 250);
    expect(onSecondaryClick).toHaveBeenCalledTimes(1);

    dispatchClick(canvas, DEFAULT_SECONDARY_MULTI_CLICK_MS + 300, [4, 4]);
    dispatchClick(canvas, DEFAULT_SECONDARY_MULTI_CLICK_MS + 380);
    expect(onSecondaryClick).toHaveBeenCalledTimes(1);

    unbind();
    canvas.remove();
  });
});
