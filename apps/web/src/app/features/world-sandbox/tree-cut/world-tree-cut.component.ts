import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import type { FixedWorldObjects } from '../../../core/engine-ports/world-sandbox.port';
import { isTypingTarget } from '../../../shared/dom/typing-target.util';
import type { WorldObjectChannel } from '../services/world-object-channel';
import { WorldTouchControlsComponent } from '../touch-controls/world-touch-controls.component';

export const TREE_CUT_CODE = 'KeyG';
/** Quantas vezes por segundo a tela procura a árvore ao alcance (a pé, 5 vezes basta). */
const LOOK_INTERVAL_MS = 200;
const MESSAGE_MS = 4_000;
const TREE_FELL = 'Árvore cortada. Ela volta em 2 minutos, para todo mundo.';
/** Meio da mata da região, para achar o teste pelo mapa. */
const REGION_PLACE = {
  INSIDE: 'Você está na região de teste',
  OUTSIDE: 'Região de teste ligada: vá para x 4700, z 3600',
} as const;
const NO_CONNECTION = 'Sem conexão com o mundo: entre na sua conta para cortar.';

/** Botão de cortar a árvore ao alcance, na região de teste com objetos fixos (`?regiao=fixa`). */
@Component({
  selector: 'cov-world-tree-cut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-tree-cut.component.html',
  styleUrl: './world-tree-cut.component.scss',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class WorldTreeCutComponent {
  readonly objects = input.required<FixedWorldObjects>();
  readonly channel = input.required<WorldObjectChannel>();

  readonly targetId = signal<string | null>(null);
  readonly place = signal<string>(REGION_PLACE.OUTSIDE);
  readonly message = signal<string | null>(null);
  private readonly asked = new Set<string>();
  private messageTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const looking = setInterval(() => {
      const objects = this.objects();
      this.targetId.set(objects.nearestTree()?.objectId ?? null);
      this.place.set(objects.insideRegion() ? REGION_PLACE.INSIDE : REGION_PLACE.OUTSIDE);
    }, LOOK_INTERVAL_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(looking);
      clearTimeout(this.messageTimer);
    });
    effect((onCleanup) => {
      const objects = this.objects();
      onCleanup(
        this.channel().listen({
          onState: ({ change, serverNowMs }) => {
            objects.applyChange(change, serverNowMs);
            if (this.asked.delete(change.objectId)) this.say(TREE_FELL);
          },
          onError: (message) => {
            this.asked.clear();
            this.say(message);
          },
          onReconnect: () => void objects.resync(),
        }),
      );
    });
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.code !== TREE_CUT_CODE || event.repeat || isTypingTarget(event.target)) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    this.cut();
  }

  cut(): void {
    const objectId = this.targetId();
    if (!objectId) return;
    this.asked.add(objectId);
    if (!this.channel().cut(objectId)) this.say(NO_CONNECTION);
  }

  private say(message: string): void {
    clearTimeout(this.messageTimer);
    this.message.set(message);
    this.messageTimer = setTimeout(() => this.message.set(null), MESSAGE_MS);
  }
}

/** Controles de ação sobre a cena, juntos no componente da página. */
export const WORLD_ACTION_COMPONENTS = [
  WorldTouchControlsComponent,
  WorldTreeCutComponent,
] as const;
