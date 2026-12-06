import { Injectable, signal } from '@angular/core';
import type {
  WorldMoveInputSource,
  WorldMoveInputState,
} from '../../../core/engine-ports/world-sandbox.port';

export const TOUCH_STICK_RULES = {
  DEAD_ZONE: 0.18,
  RUN_THRESHOLD: 0.88,
} as const;

export interface TouchStickVector {
  readonly x: number;
  readonly y: number;
}

export function normalizeStickVector(dx: number, dy: number, radiusPx: number): TouchStickVector {
  if (radiusPx <= 0) return { x: 0, y: 0 };
  const length = Math.hypot(dx, dy);
  const scale = length > radiusPx ? radiusPx / length : 1;
  return { x: (dx * scale) / radiusPx, y: (dy * scale) / radiusPx };
}

export function stickToMoveInput(stick: TouchStickVector): Omit<WorldMoveInputState, 'jump'> {
  const magnitude = Math.hypot(stick.x, stick.y);
  if (magnitude < TOUCH_STICK_RULES.DEAD_ZONE) {
    return { forward: 0, right: 0, run: false };
  }
  return {
    forward: -stick.y,
    right: stick.x,
    run: magnitude >= TOUCH_STICK_RULES.RUN_THRESHOLD,
  };
}

@Injectable()
export class WorldTouchInputStore implements WorldMoveInputSource {
  private readonly stickSignal = signal<TouchStickVector>({ x: 0, y: 0 });
  private jumpQueued = false;
  readonly stick = this.stickSignal.asReadonly();

  setStick(stick: TouchStickVector): void {
    this.stickSignal.set(stick);
  }

  releaseStick(): void {
    this.stickSignal.set({ x: 0, y: 0 });
  }

  queueJump(): void {
    this.jumpQueued = true;
  }

  consume(): WorldMoveInputState {
    const jump = this.jumpQueued;
    this.jumpQueued = false;
    return { ...stickToMoveInput(this.stickSignal()), jump };
  }
}
