import { DestroyRef, type Signal, inject, signal } from '@angular/core';
import type { WorldViewHeading } from '../../../core/engine-ports/world-sandbox.port';
import { type HeadingDegrees, sameHeading, toHeadingDegrees } from './world-heading.model';

export type HeadingSource = () => WorldViewHeading | null;

export interface FrameScheduler {
  readonly request: (callback: () => void) => number;
  readonly cancel: (handle: number) => void;
}

function browserFrames(): FrameScheduler | null {
  if (typeof requestAnimationFrame !== 'function') return null;
  return {
    request: (callback) => requestAnimationFrame(callback),
    cancel: (handle) => cancelAnimationFrame(handle),
  };
}

/**
 * Lê a direção da câmera e do herói a cada quadro e só avisa a tela quando muda
 * pelo menos 1°, para a bússola e a setinha do mapa girarem sem redesenhar à toa.
 * Precisa rodar num contexto de injeção (construtor ou campo de componente).
 */
export function injectHeadingSignal(
  read: () => HeadingSource,
  frames: FrameScheduler | null = browserFrames(),
): Signal<HeadingDegrees | null> {
  const heading = signal<HeadingDegrees | null>(null, { equal: sameHeading });
  const sample = (): void => {
    const raw = read()();
    heading.set(raw ? toHeadingDegrees(raw) : null);
  };
  if (!frames) return heading.asReadonly();
  let handle = 0;
  const loop = (): void => {
    sample();
    handle = frames.request(loop);
  };
  handle = frames.request(loop);
  inject(DestroyRef).onDestroy(() => frames.cancel(handle));
  return heading.asReadonly();
}
