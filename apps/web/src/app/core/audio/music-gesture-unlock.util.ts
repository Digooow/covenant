const GESTURE_UNLOCK_EVENTS = ['click', 'keydown'] as const;

export class DocumentGestureUnlock {
  private bound = false;

  constructor(
    private readonly doc: Document,
    private readonly onGesture: () => void,
  ) {}

  get isBound(): boolean {
    return this.bound;
  }

  bind(): void {
    if (this.bound) {
      return;
    }
    this.bound = true;
    for (const eventName of GESTURE_UNLOCK_EVENTS) {
      this.doc.addEventListener(eventName, this.onGesture, { passive: true });
    }
  }

  unbind(): void {
    if (!this.bound) {
      return;
    }
    this.bound = false;
    for (const eventName of GESTURE_UNLOCK_EVENTS) {
      this.doc.removeEventListener(eventName, this.onGesture);
    }
  }
}
