export const SECONDARY_MOUSE_BUTTON = 2;
const DEFAULT_CLICK_DRAG_TOLERANCE_PX = 6;
export const DEFAULT_SECONDARY_MULTI_CLICK_MS = 400;

export interface SecondaryClickOptions {
  readonly canvas: HTMLCanvasElement;
  readonly maxDragPx?: number;
  readonly requiredClicks?: number;
  readonly multiClickWindowMs?: number;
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

interface ClickSequenceState {
  count: number;
  lastClickAtMs: number | null;
}

function pointerIdOf(event: PointerEvent): number {
  return Number.isFinite(event.pointerId) ? event.pointerId : -1;
}

function eventTimestampMs(event: PointerEvent): number {
  return Number.isFinite(event.timeStamp) ? event.timeStamp : performance.now();
}

function resetClickSequence(sequence: ClickSequenceState): void {
  sequence.count = 0;
  sequence.lastClickAtMs = null;
}

function advanceClickSequence(
  sequence: ClickSequenceState,
  nowMs: number,
  requiredClicks: number,
  windowMs: number,
): boolean {
  const withinWindow =
    sequence.lastClickAtMs !== null && nowMs - sequence.lastClickAtMs <= windowMs;
  const nextCount = withinWindow ? sequence.count + 1 : 1;
  if (nextCount >= requiredClicks) {
    resetClickSequence(sequence);
    return true;
  }
  sequence.count = nextCount;
  sequence.lastClickAtMs = nowMs;
  return false;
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

function trackSecondaryMove(
  pending: PendingSecondaryPress,
  event: PointerEvent,
  maxDragPx: number,
): void {
  // O mesmo evento chega pelo canvas e pelo window; só pode ser somado uma vez.
  if (pending.lastMove === event) return;
  pending.lastMove = event;
  // Com pointer lock o clientX/Y fica congelado; só movementX/Y revela o arraste.
  pending.travelPx += Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0);
  const offsetPx = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
  if (Math.max(offsetPx, pending.travelPx) > maxDragPx) pending.dragged = true;
}

function isValidSecondaryRelease(
  canvas: HTMLCanvasElement,
  press: PendingSecondaryPress,
  event: PointerEvent,
  maxDragPx: number,
): boolean {
  if (event.button !== SECONDARY_MOUSE_BUTTON || press.dragged) return false;
  const moved = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
  return moved <= maxDragPx && isReleaseInsideCanvas(canvas, event);
}

export function bindCanvasSecondaryClick(options: SecondaryClickOptions): () => void {
  const { canvas, canStart, onSecondaryClick } = options;
  const maxDragPx = options.maxDragPx ?? DEFAULT_CLICK_DRAG_TOLERANCE_PX;
  const requiredClicks = Math.max(1, Math.floor(options.requiredClicks ?? 1));
  const multiClickWindowMs = options.multiClickWindowMs ?? DEFAULT_SECONDARY_MULTI_CLICK_MS;
  const sequence: ClickSequenceState = { count: 0, lastClickAtMs: null };
  let pending: PendingSecondaryPress | null = null;

  const suppressContextMenu = (event: Event) => event.preventDefault();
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
    if (pending?.pointerId === pointerIdOf(event)) trackSecondaryMove(pending, event, maxDragPx);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (pending?.pointerId !== pointerIdOf(event)) return;
    const press = pending;
    pending = null;
    if (!isValidSecondaryRelease(canvas, press, event, maxDragPx)) {
      resetClickSequence(sequence);
      return;
    }
    if (
      advanceClickSequence(sequence, eventTimestampMs(event), requiredClicks, multiClickWindowMs)
    ) {
      onSecondaryClick(event);
    }
  };
  const clearPending = () => {
    pending = null;
    resetClickSequence(sequence);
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
