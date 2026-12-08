export const RIGHT_BUTTON_GUARD = {
  BUTTON: 2,
  BUTTONS_MASK: 2,
  MIDDLE_BUTTON: 1,
  NAVIGATION_BUTTONS: [3, 4],
  TAP_MAX_TRAVEL_PX: 6,
  TAP_MAX_DURATION_MS: 350,
} as const;

const MOUSE_POINTER_TYPES = new Set(['mouse', 'pen']);
const NAVIGATION_BUTTONS = new Set<number>(RIGHT_BUTTON_GUARD.NAVIGATION_BUTTONS);
const EDITABLE_SELECTOR = 'input, textarea, [contenteditable="true"]';

export function isRightButtonTap(travelPx: number, durationMs: number): boolean {
  return (
    travelPx <= RIGHT_BUTTON_GUARD.TAP_MAX_TRAVEL_PX &&
    durationMs <= RIGHT_BUTTON_GUARD.TAP_MAX_DURATION_MS
  );
}

export function keepsNativeContextMenu(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null;
}

function suppressContextMenu(event: MouseEvent): void {
  if (keepsNativeContextMenu(event.target)) return;
  event.preventDefault();
}

function suppressNavigationButtons(event: MouseEvent): void {
  if (!NAVIGATION_BUTTONS.has(event.button)) return;
  event.preventDefault();
}

function suppressMiddleAutoscroll(event: MouseEvent): void {
  if (event.button !== RIGHT_BUTTON_GUARD.MIDDLE_BUTTON) return;
  event.preventDefault();
}

function bindPageWideSuppression(canvas: HTMLCanvasElement): () => void {
  const page = canvas.ownerDocument;
  const navigationEvents = ['mousedown', 'mouseup', 'auxclick'] as const;
  page.addEventListener('contextmenu', suppressContextMenu, true);
  navigationEvents.forEach((type) => page.addEventListener(type, suppressNavigationButtons, true));
  canvas.addEventListener('mousedown', suppressMiddleAutoscroll);
  return () => {
    page.removeEventListener('contextmenu', suppressContextMenu, true);
    navigationEvents.forEach((type) =>
      page.removeEventListener(type, suppressNavigationButtons, true),
    );
    canvas.removeEventListener('mousedown', suppressMiddleAutoscroll);
  };
}

export function rightButtonReleasedUnseen(pressed: boolean, buttons: number): boolean {
  return pressed && (buttons & RIGHT_BUTTON_GUARD.BUTTONS_MASK) === 0;
}

function releaseEvent(source: PointerEvent): PointerEvent {
  return new PointerEvent('pointerup', {
    bubbles: true,
    button: RIGHT_BUTTON_GUARD.BUTTON,
    buttons: source.buttons,
    pointerId: source.pointerId,
    pointerType: source.pointerType,
    clientX: source.clientX,
    clientY: source.clientY,
  });
}

export function bindRightButtonGuard(canvas: HTMLCanvasElement, onTap: () => void): () => void {
  const page = canvas.ownerDocument;
  let pressedAtMs: number | null = null;
  let travelPx = 0;
  let disposed = false;

  const releasePointerLockIfIdle = () => {
    if (
      (pressedAtMs === null || disposed) &&
      page.pointerLockElement === canvas &&
      typeof page.exitPointerLock === 'function'
    ) {
      page.exitPointerLock();
    }
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== RIGHT_BUTTON_GUARD.BUTTON || !MOUSE_POINTER_TYPES.has(event.pointerType))
      return;
    event.preventDefault();
    pressedAtMs = event.timeStamp;
    travelPx = 0;
    if (typeof canvas.requestPointerLock === 'function') {
      void Promise.resolve(canvas.requestPointerLock())
        .then(releasePointerLockIfIdle)
        .catch(() => undefined);
    }
  };
  const onPointerMove = (event: PointerEvent) => {
    if (pressedAtMs === null) return;
    if (rightButtonReleasedUnseen(true, event.buttons)) {
      canvas.dispatchEvent(releaseEvent(event));
      return;
    }
    travelPx += Math.abs(event.movementX) + Math.abs(event.movementY);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (event.button !== RIGHT_BUTTON_GUARD.BUTTON || pressedAtMs === null) return;
    const tapped = isRightButtonTap(travelPx, event.timeStamp - pressedAtMs);
    pressedAtMs = null;
    releasePointerLockIfIdle();
    if (tapped) onTap();
  };

  const releasePageWide = bindPageWideSuppression(canvas);
  canvas.addEventListener('pointerdown', onPointerDown);
  page.addEventListener('pointermove', onPointerMove);
  page.addEventListener('pointerup', onPointerUp);
  page.addEventListener('pointerlockchange', releasePointerLockIfIdle);

  return () => {
    disposed = true;
    pressedAtMs = null;
    releasePointerLockIfIdle();
    releasePageWide();
    canvas.removeEventListener('pointerdown', onPointerDown);
    page.removeEventListener('pointermove', onPointerMove);
    page.removeEventListener('pointerup', onPointerUp);
    page.removeEventListener('pointerlockchange', releasePointerLockIfIdle);
  };
}
