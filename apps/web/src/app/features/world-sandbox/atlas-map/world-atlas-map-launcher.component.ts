import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { type WorldMapLayout, type WorldPlanarPoint } from '@covenant/shared';
import { environment } from '../../../../environments/environment';
import { AuthStore } from '../../../core/stores/auth.store';
import { isTypingTarget } from '../../../shared/dom/typing-target.util';
import { type HeadingSource } from '../compass/world-heading.reader';
import { WorldSyncStore } from '../services/world-sync.store';
import { type AtlasMapPeer, WorldAtlasMapComponent } from './world-atlas-map.component';
import { AtlasMapRasterStore } from './world-atlas-map.store';

export const ATLAS_MAP_TOGGLE_CODE = 'KeyM';

@Component({
  selector: 'cov-world-atlas-map-launcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WorldAtlasMapComponent],
  template: `
    @if (available()) {
      <button
        type="button"
        class="cov-btn world-atlas-launcher"
        aria-keyshortcuts="M"
        [attr.aria-expanded]="open()"
        (click)="toggle()"
      >
        Mapa
      </button>
      @if (open()) {
        <cov-world-atlas-map
          [layout]="layout()"
          [player]="player()"
          [peers]="peers()"
          [readHeading]="heading()"
          (teleport)="onTeleport($event)"
          (closed)="close()"
        />
      }
    }
  `,
  host: {
    '(window:keydown)': 'onKeydown($event)',
  },
})
export class WorldAtlasMapLauncherComponent {
  private readonly auth = inject(AuthStore);
  private readonly sync = inject(WorldSyncStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly layout = input.required<WorldMapLayout>();
  readonly locate = input<() => WorldPlanarPoint | null>(() => null);
  readonly heading = input<HeadingSource>(() => null);

  readonly available = computed(
    () => this.auth.isAdmin() || environment.unlockGameFeaturesWithoutLogin,
  );
  readonly open = signal(false);
  readonly player = signal<WorldPlanarPoint | null>(null);
  readonly peers = signal<readonly AtlasMapPeer[]>([]);

  constructor() {
    const rasters = inject(AtlasMapRasterStore);
    // Deixa o mapa do mundo pronto enquanto o jogo carrega: ao apertar M ele já abre cheio.
    effect(() => {
      const layout = this.layout();
      if (this.available()) untracked(() => void rasters.prepare(layout));
    });
  }

  toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.player.set(this.locate()());
    this.peers.set(
      this.sync.sampleRemoteAvatars(performance.now()).map((view) => ({
        name: view.username,
        point: { x: view.position.x, z: view.position.z },
      })),
    );
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  onTeleport(target: WorldPlanarPoint): void {
    this.sync.requestTeleport(target);
    this.close();
  }

  onKeydown(event: KeyboardEvent): void {
    // Com o mundo minimizado o componente segue vivo fora do DOM; M não deve abrir o mapa.
    if (!this.host.nativeElement.isConnected) return;
    if (!this.available() || event.code !== ATLAS_MAP_TOGGLE_CODE || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
    event.preventDefault();
    this.toggle();
  }
}
