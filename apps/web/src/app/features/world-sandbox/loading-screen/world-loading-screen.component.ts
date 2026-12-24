import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type {
  WorldLoadProgress,
  WorldLoadStageProgress,
} from '../../../core/engine-ports/world-sandbox.port';

const TITLES = {
  entrada: 'Preparando o mundo',
  viagem: 'Carregando o destino',
} as const;

const PERCENT = 100;
const MS_PER_SECOND = 1_000;

export interface WorldLoadingStageView {
  readonly id: string;
  readonly label: string;
  readonly percent: number;
  readonly done: boolean;
  readonly count: string;
}

function stageCount(stage: WorldLoadStageProgress, done: boolean): string {
  if (stage.total > 1) return `${stage.done} de ${stage.total}`;
  return done ? 'pronto' : 'aguardando';
}

function toStageView(stage: WorldLoadStageProgress): WorldLoadingStageView {
  const total = Math.max(stage.total, 1);
  const done = stage.done >= stage.total;
  return {
    id: stage.id,
    label: stage.label,
    percent: done ? PERCENT : Math.floor((stage.done / total) * PERCENT),
    done,
    count: stageCount(stage, done),
  };
}

/**
 * Tela de carregamento do mundo: fica na frente da cena até tudo em volta do
 * herói estar pronto, com a barra geral e a de cada etapa (progresso real).
 */
@Component({
  selector: 'cov-world-loading-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-loading-screen.component.html',
  styleUrl: './world-loading-screen.component.scss',
})
export class WorldLoadingScreenComponent {
  readonly progress = input<WorldLoadProgress | null>(null);

  readonly title = computed(() => TITLES[this.progress()?.reason ?? 'entrada']);
  readonly percent = computed(() => Math.floor((this.progress()?.fraction ?? 0) * PERCENT));
  /** Segundos desde que a tela abriu, para quem espera saber que o carregamento anda. */
  readonly elapsed = computed(() => {
    const ms = this.progress()?.elapsedMs;
    return ms === undefined ? null : `${Math.floor(ms / MS_PER_SECOND)} s`;
  });
  readonly stages = computed(() =>
    (this.progress()?.stages ?? []).map((stage) => toStageView(stage)),
  );
}
