import { Injectable, signal } from '@angular/core';
import type {
  FreeFlightSource,
  FreeFlightState,
} from '../../../core/engine-ports/world-sandbox.port';
import { GROUNDED_FREE_FLIGHT, stepSpeedMultiplier } from './world-free-flight.model';

export const FREE_FLIGHT_TOGGLE_CODE = 'KeyF';
const NOCLIP_CODE = 'KeyN';
const UP_CODES: ReadonlySet<string> = new Set(['Space', 'KeyE']);
const DOWN_CODES: ReadonlySet<string> = new Set(['KeyC', 'KeyQ']);
const FASTER_CODES: ReadonlySet<string> = new Set(['Equal', 'BracketRight', 'NumpadAdd']);
const SLOWER_CODES: ReadonlySet<string> = new Set(['Minus', 'BracketLeft', 'NumpadSubtract']);

/** O que a tecla fez: o HUD usa `landed` para pedir o pouso autoritativo ao servidor. */
export type FreeFlightKeyEffect = 'took-off' | 'landed' | 'handled' | null;

/**
 * Estado do voo livre (MEL-34). O HUD decide se a conta pode voar; a store só guarda
 * o estado e as teclas seguradas, e o renderer lê `read()` a cada quadro.
 */
@Injectable()
export class WorldFreeFlightStore implements FreeFlightSource {
  private readonly heldVertical = new Set<string>();
  private readonly activeSignal = signal(false);
  private readonly noclipSignal = signal(false);
  private readonly speedSignal = signal(GROUNDED_FREE_FLIGHT.speedMultiplier);
  private readonly cachedState: {
    active: boolean;
    noclip: boolean;
    speedMultiplier: number;
    vertical: number;
  } = { ...GROUNDED_FREE_FLIGHT };

  readonly active = this.activeSignal.asReadonly();
  readonly noclip = this.noclipSignal.asReadonly();
  readonly speedMultiplier = this.speedSignal.asReadonly();

  readonly read = (): FreeFlightState => {
    this.cachedState.active = this.activeSignal();
    this.cachedState.noclip = this.noclipSignal();
    this.cachedState.speedMultiplier = this.speedSignal();
    this.cachedState.vertical = this.verticalAxis();
    return this.cachedState;
  };

  toggle(): FreeFlightKeyEffect {
    const next = !this.activeSignal();
    this.activeSignal.set(next);
    this.heldVertical.clear();
    return next ? 'took-off' : 'landed';
  }

  toggleNoclip(): void {
    this.noclipSignal.update((value) => !value);
  }

  changeSpeed(direction: 1 | -1): void {
    this.speedSignal.update((value) => stepSpeedMultiplier(value, direction));
  }

  keydown(code: string): FreeFlightKeyEffect {
    if (code === FREE_FLIGHT_TOGGLE_CODE) return this.toggle();
    if (!this.activeSignal()) return null;
    if (UP_CODES.has(code) || DOWN_CODES.has(code)) {
      this.heldVertical.add(code);
      return 'handled';
    }
    if (code === NOCLIP_CODE) this.toggleNoclip();
    else if (FASTER_CODES.has(code)) this.changeSpeed(1);
    else if (SLOWER_CODES.has(code)) this.changeSpeed(-1);
    else return null;
    return 'handled';
  }

  keyup(code: string): void {
    this.heldVertical.delete(code);
  }

  /** Solta as teclas, por exemplo quando a janela perde o foco. */
  releaseKeys(): void {
    this.heldVertical.clear();
  }

  land(): void {
    this.activeSignal.set(false);
    this.heldVertical.clear();
  }

  private verticalAxis(): number {
    let axis = 0;
    for (const code of this.heldVertical) axis += UP_CODES.has(code) ? 1 : -1;
    return Math.sign(axis);
  }
}
