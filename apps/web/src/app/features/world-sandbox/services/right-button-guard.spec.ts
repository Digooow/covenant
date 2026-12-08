import {
  RIGHT_BUTTON_GUARD,
  bindRightButtonGuard,
  isRightButtonTap,
  keepsNativeContextMenu,
  rightButtonReleasedUnseen,
} from './right-button-guard';

interface PointerInit {
  readonly button: number;
  readonly timeStamp?: number;
  readonly movement?: number;
  readonly buttons?: number;
}

function pointer(type: string, init: PointerInit): PointerEvent {
  const event = new MouseEvent(type, { button: init.button, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  Object.defineProperty(event, 'timeStamp', { value: init.timeStamp ?? 0 });
  Object.defineProperty(event, 'movementX', { value: init.movement ?? 0 });
  Object.defineProperty(event, 'movementY', { value: 0 });
  Object.defineProperty(event, 'buttons', {
    value: init.buttons ?? RIGHT_BUTTON_GUARD.BUTTONS_MASK,
  });
  return event as PointerEvent;
}

function mouse(type: string, button: number): MouseEvent {
  return new MouseEvent(type, { button, bubbles: true, cancelable: true });
}

function mountCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'requestPointerLock', { value: vi.fn() });
  document.body.appendChild(canvas);
  return canvas;
}

describe('Right button guard', () => {
  it('tells a quick click apart from a drag', () => {
    expect(isRightButtonTap(0, 120)).toBe(true);
    expect(isRightButtonTap(RIGHT_BUTTON_GUARD.TAP_MAX_TRAVEL_PX + 1, 120)).toBe(false);
    expect(isRightButtonTap(0, RIGHT_BUTTON_GUARD.TAP_MAX_DURATION_MS + 1)).toBe(false);
  });

  it('keeps the native menu only inside text fields', () => {
    const field = document.createElement('input');
    expect(keepsNativeContextMenu(field)).toBe(true);
    expect(keepsNativeContextMenu(document.createElement('div'))).toBe(false);
    expect(keepsNativeContextMenu(null)).toBe(false);
  });

  it('blocks the browser menu and the back and forward buttons on the whole page', () => {
    const canvas = mountCanvas();
    const panel = document.createElement('div');
    document.body.appendChild(panel);
    const release = bindRightButtonGuard(canvas, vi.fn());

    const menuOverHud = mouse('contextmenu', RIGHT_BUTTON_GUARD.BUTTON);
    panel.dispatchEvent(menuOverHud);
    expect(menuOverHud.defaultPrevented).toBe(true);
    const back = mouse('mouseup', RIGHT_BUTTON_GUARD.NAVIGATION_BUTTONS[0]);
    panel.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);

    release();
    const afterRelease = mouse('contextmenu', RIGHT_BUTTON_GUARD.BUTTON);
    panel.dispatchEvent(afterRelease);
    expect(afterRelease.defaultPrevented).toBe(false);
    canvas.remove();
    panel.remove();
  });

  it('stops on a right click, locks the pointer while held and ignores drags', () => {
    const canvas = mountCanvas();
    const onTap = vi.fn();
    const release = bindRightButtonGuard(canvas, onTap);
    const button = RIGHT_BUTTON_GUARD.BUTTON;

    canvas.dispatchEvent(pointer('pointerdown', { button, timeStamp: 0 }));
    expect(canvas.requestPointerLock).toHaveBeenCalled();
    document.dispatchEvent(pointer('pointerup', { button, timeStamp: 100 }));
    expect(onTap).toHaveBeenCalledTimes(1);

    canvas.dispatchEvent(pointer('pointerdown', { button, timeStamp: 200 }));
    document.dispatchEvent(pointer('pointermove', { button, movement: 40 }));
    document.dispatchEvent(pointer('pointerup', { button, timeStamp: 300 }));
    expect(onTap).toHaveBeenCalledTimes(1);

    release();
    canvas.remove();
  });

  it('lets go of the camera when the browser swallows the right button release', () => {
    expect(rightButtonReleasedUnseen(true, 0)).toBe(true);
    expect(rightButtonReleasedUnseen(true, RIGHT_BUTTON_GUARD.BUTTONS_MASK)).toBe(false);
    expect(rightButtonReleasedUnseen(false, 0)).toBe(false);

    const canvas = mountCanvas();
    const release = bindRightButtonGuard(canvas, vi.fn());
    const releases: number[] = [];
    canvas.addEventListener('pointerup', (event) => releases.push(event.button));
    canvas.dispatchEvent(pointer('pointerdown', { button: RIGHT_BUTTON_GUARD.BUTTON }));
    document.dispatchEvent(pointer('pointermove', { button: -1, buttons: 0 }));
    document.dispatchEvent(pointer('pointermove', { button: -1, buttons: 0 }));
    expect(releases).toEqual([RIGHT_BUTTON_GUARD.BUTTON]);

    release();
    canvas.remove();
  });

  it('exits pointer lock when requestPointerLock settles after pointerup', async () => {
    const canvas = document.createElement('canvas');
    let lockedEl: Element | null = null;
    let resolveLock: (() => void) | undefined;
    Object.defineProperty(canvas, 'requestPointerLock', {
      value: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveLock = () => {
              lockedEl = canvas;
              resolve();
            };
          }),
      ),
    });
    const exitSpy = vi.fn(() => {
      lockedEl = null;
    });
    const originalLockDesc = Object.getOwnPropertyDescriptor(document, 'pointerLockElement');
    const originalExitDesc = Object.getOwnPropertyDescriptor(document, 'exitPointerLock');
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => lockedEl,
    });
    Object.defineProperty(document, 'exitPointerLock', {
      configurable: true,
      value: exitSpy,
    });
    document.body.appendChild(canvas);

    try {
      const release = bindRightButtonGuard(canvas, vi.fn());
      canvas.dispatchEvent(pointer('pointerdown', { button: RIGHT_BUTTON_GUARD.BUTTON }));
      document.dispatchEvent(
        pointer('pointerup', { button: RIGHT_BUTTON_GUARD.BUTTON, timeStamp: 50 }),
      );
      expect(exitSpy).not.toHaveBeenCalled();

      resolveLock?.();
      await Promise.resolve();
      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(lockedEl).toBeNull();
      release();
    } finally {
      if (originalLockDesc) {
        Object.defineProperty(document, 'pointerLockElement', originalLockDesc);
      } else {
        Reflect.deleteProperty(document, 'pointerLockElement');
      }
      if (originalExitDesc) {
        Object.defineProperty(document, 'exitPointerLock', originalExitDesc);
      } else {
        Reflect.deleteProperty(document, 'exitPointerLock');
      }
      canvas.remove();
    }
  });
});
