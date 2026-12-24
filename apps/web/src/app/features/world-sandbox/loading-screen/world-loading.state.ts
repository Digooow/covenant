import {
  type Signal,
  type WritableSignal,
  computed,
  effect,
  signal,
  untracked,
} from '@angular/core';
import type { WorldLoadProgress } from '../../../core/engine-ports/world-sandbox.port';

export type WorldSceneState = 'loading' | 'ready' | 'failed';

/** Por que a cena 3D não abriu: sem WebGL2, montagem parada, placa de vídeo perdeu a cena ou erro. */
export type WorldLoadFailure = 'webgl' | 'timeout' | 'context' | 'error';

export interface WorldLoadingState {
  readonly progress: Signal<WorldLoadProgress | null>;
  /** Tela de carregamento na frente: montando a cena ou segurando o jogo até tudo ficar pronto. */
  readonly visible: Signal<boolean>;
  readonly failure: Signal<WorldLoadFailure | null>;
  readonly set: (progress: WorldLoadProgress) => void;
  readonly reset: () => void;
  readonly setState: (state: 'ready' | 'failed') => void;
  /** Tira a tela de carregamento e mostra o motivo (nunca fica em 0% para sempre). */
  readonly fail: (reason: WorldLoadFailure) => void;
  /** Volta para o carregamento: a página monta a cena de novo. */
  readonly retry: () => void;
}

/**
 * Estado da tela de carregamento. Com `webgl2Ready` (chamado no construtor do
 * componente), sem WebGL2 a cena nunca montaria: a tela sai e mostra o motivo.
 */
export function createWorldLoadingState(
  sceneState: WritableSignal<WorldSceneState>,
  webgl2Ready?: () => boolean,
): WorldLoadingState {
  const progress = signal<WorldLoadProgress | null>(null);
  const failure = signal<WorldLoadFailure | null>(null);
  const fail = (reason: WorldLoadFailure) => {
    failure.set(reason);
    sceneState.set('failed');
  };
  if (webgl2Ready) {
    effect(() => {
      if (!webgl2Ready()) untracked(() => fail('webgl'));
    });
  }
  return {
    progress: progress.asReadonly(),
    visible: computed(
      () =>
        sceneState() === 'loading' || (sceneState() === 'ready' && progress()?.holding === true),
    ),
    failure: failure.asReadonly(),
    set: (next) => progress.set(next),
    reset: () => progress.set(null),
    setState: (state) => {
      if (state === 'failed') fail('error');
      else sceneState.set(state);
    },
    fail,
    retry: () => {
      failure.set(null);
      progress.set(null);
      sceneState.set('loading');
    },
  };
}
