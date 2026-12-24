import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { WorldLoadingScreenComponent } from './world-loading-screen.component';
import type { WorldLoadFailure } from './world-loading.state';

const MESSAGES: Readonly<Record<WorldLoadFailure, string>> = {
  webgl:
    'Seu navegador está sem WebGL2 agora, então a cena 3D não abre. Reinicie o navegador e confira se a aceleração por hardware está ligada.',
  timeout:
    'A cena 3D parou de carregar por mais de 90 segundos. Confira a conexão e tente de novo.',
  context: 'A placa de vídeo perdeu a cena 3D (contexto perdido). Tente de novo.',
  error:
    'A cena 3D não conseguiu iniciar. Tente de novo; se continuar, o console do navegador mostra o motivo.',
};

/** Aviso no lugar da tela de carregamento quando a cena 3D não abre, com o motivo e nova tentativa. */
@Component({
  selector: 'cov-world-load-failure',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cov-glass-card world-load-failure" role="alert">
      <p class="world-load-failure__message">{{ message() }}</p>
      @if (canRetry()) {
        <button type="button" class="cov-btn" (click)="retry.emit()">Tentar de novo</button>
      }
    </div>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      z-index: var(--game-z-hud);
      display: grid;
      place-items: center;
      padding: 1rem;
      pointer-events: none;
    }
    .world-load-failure {
      max-inline-size: min(30rem, 90vw);
      padding: var(--game-space-4);
      color: var(--game-ink-primary);
      display: grid;
      gap: 0.75rem;
      justify-items: start;
      pointer-events: auto;
    }
    .world-load-failure__message {
      margin: 0;
    }
  `,
})
export class WorldLoadFailureComponent {
  readonly reason = input.required<WorldLoadFailure>();
  readonly retry = output<void>();

  readonly message = computed(() => MESSAGES[this.reason()]);
  /** Sem WebGL2 tentar de novo não muda nada: o navegador precisa reiniciar. */
  readonly canRetry = computed(() => this.reason() !== 'webgl');
}

/** Tela de carregamento e aviso de falha, juntos no componente da página. */
export const WORLD_LOADING_COMPONENTS = [
  WorldLoadingScreenComponent,
  WorldLoadFailureComponent,
] as const;
