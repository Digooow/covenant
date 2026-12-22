import { type Signal, type WritableSignal, computed, signal } from '@angular/core';
import type { WorldLoadProgress } from '../../../core/engine-ports/world-sandbox.port';

export type WorldSceneState = 'loading' | 'ready' | 'failed';

export interface WorldLoadingState {
  readonly progress: Signal<WorldLoadProgress | null>;
  /** Tela de carregamento na frente: montando a cena ou segurando o jogo até tudo ficar pronto. */
  readonly visible: Signal<boolean>;
  readonly set: (progress: WorldLoadProgress) => void;
  readonly reset: () => void;
  readonly setState: (state: 'ready' | 'failed') => void;
}

export function createWorldLoadingState(
  sceneState: WritableSignal<WorldSceneState>,
): WorldLoadingState {
  const progress = signal<WorldLoadProgress | null>(null);
  return {
    progress: progress.asReadonly(),
    visible: computed(
      () =>
        sceneState() === 'loading' || (sceneState() === 'ready' && progress()?.holding === true),
    ),
    set: (next) => progress.set(next),
    reset: () => progress.set(null),
    setState: (state) => sceneState.set(state),
  };
}
