export const SECONDARY_MOUSE_BUTTON = 2;
const DEFAULT_CLICK_DRAG_TOLERANCE_PX = 6;

export interface SecondaryClickOptions {
  readonly canvas: HTMLCanvasElement;
  readonly maxDragPx?: number;
  readonly canStart?: () => boolean;
  readonly onSecondaryClick: (event: PointerEvent) => void;
}

interface PendingSecondaryPress {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  dragged: boolean;
  travelPx: number;
  lastMove: PointerEvent | null;
}

function pointerIdOf(event: PointerEvent): number {
  return Number.isFinite(event.pointerId) ? event.pointerId : -1;
}

function isReleaseInsideCanvas(canvas: HTMLCanvasElement, event: PointerEvent): boolean {
  if (event.target !== canvas) return false;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return true;
  return (
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom
  );
}

export function bindCanvasSecondaryClick(options: SecondaryClickOptions): () => void {
  const { canvas, canStart, onSecondaryClick } = options;
  const maxDragPx = options.maxDragPx ?? DEFAULT_CLICK_DRAG_TOLERANCE_PX;
  let pending: PendingSecondaryPress | null = null;

  const suppressContextMenu = (event: Event) => {
    event.preventDefault();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== SECONDARY_MOUSE_BUTTON || event.pointerType === 'touch') return;
    if (canStart?.() === false) return;
    pending = {
      pointerId: pointerIdOf(event),
      startX: event.clientX,
      startY: event.clientY,
      dragged: false,
      travelPx: 0,
      lastMove: null,
    };
  };

  const onPointerMove = (event: PointerEvent) => {
    // O mesmo evento chega pelo canvas e pelo window; só pode ser somado uma vez.
    if (pending?.pointerId !== pointerIdOf(event) || pending.lastMove === event) return;
    pending.lastMove = event;
    // Com pointer lock o clientX/Y fica congelado; só movementX/Y revela o arraste.
    pending.travelPx += Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0);
    const offsetPx = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
    if (Math.max(offsetPx, pending.travelPx) > maxDragPx) pending.dragged = true;
  };

  const onPointerUp = (event: PointerEvent) => {
    if (pending?.pointerId !== pointerIdOf(event)) return;
    const press = pending;
    pending = null;
    if (event.button !== SECONDARY_MOUSE_BUTTON) return;
    const moved = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
    if (press.dragged || moved > maxDragPx || !isReleaseInsideCanvas(canvas, event)) return;
    onSecondaryClick(event);
  };

  const clearPending = () => {
    pending = null;
  };

  canvas.addEventListener('contextmenu', suppressContextMenu);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  globalThis.addEventListener('pointermove', onPointerMove);
  globalThis.addEventListener('pointerup', onPointerUp);
  globalThis.addEventListener('pointercancel', clearPending);
  globalThis.addEventListener('blur', clearPending);

  return () => {
    canvas.removeEventListener('contextmenu', suppressContextMenu);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    globalThis.removeEventListener('pointermove', onPointerMove);
    globalThis.removeEventListener('pointerup', onPointerUp);
    globalThis.removeEventListener('pointercancel', clearPending);
    globalThis.removeEventListener('blur', clearPending);
  };
}
