import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DEFAULT_WORLD_MAP_ID } from '@covenant/shared';
import {
  WORLD_SANDBOX_MOUNTER,
  type WorldSandboxSceneController,
} from '../../core/engine-ports/world-sandbox.port';
import { ChibiAppearanceStore } from '../../core/stores/chibi-appearance.store';
import { QualityStore } from '../../core/stores/quality.store';
import { ChibiAppearancePanelComponent } from './components/chibi-appearance-panel.component';
import { WorldSyncStore, type WorldSyncStatus } from './services/world-sync.store';

const SYNC_STATUS_LABELS: Record<WorldSyncStatus, string> = {
  idle: 'Sincronização inativa',
  connecting: 'Conectando ao mundo…',
  online: 'Sincronizado',
  offline: 'Offline · modo solo',
  unauthenticated: 'Sessão expirada · modo solo',
};

@Component({
  selector: 'cov-world-sandbox-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WorldSyncStore],
  imports: [ChibiAppearancePanelComponent],
  templateUrl: './world-sandbox-page.component.html',
  styleUrl: './world-sandbox-page.component.scss',
  host: { '(window:resize)': 'onResize()' },
})
export class WorldSandboxPageComponent implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly quality = inject(QualityStore);
  private readonly loadMounter = inject(WORLD_SANDBOX_MOUNTER);
  private readonly appearance = inject(ChibiAppearanceStore);
  readonly sync = inject(WorldSyncStore);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('worldCanvas');
  private controller: WorldSandboxSceneController | null = null;
  private mounting = false;
  private disposed = false;

  readonly sceneState = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly canUseWebGl = computed(
    () =>
      this.isBrowser && this.quality.profile().webgl2Supported && this.sceneState() !== 'failed',
  );
  readonly syncLabel = computed(() => SYNC_STATUS_LABELS[this.sync.status()]);
  readonly syncOnline = computed(() => this.sync.status() === 'online');

  constructor() {
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement;
      if (!canvas || !this.canUseWebGl() || this.controller || this.mounting) return;
      untracked(() => void this.mountScene(canvas));
    });
    effect(() => {
      const reduced = this.quality.reducedMotion();
      this.controller?.setReducedMotion(reduced);
    });
    effect(() => {
      const appearance = this.appearance.appearance();
      this.controller?.setAppearance(appearance);
    });
  }

  onResetCamera(): void {
    this.controller?.resetCamera();
  }

  onAppearancePreview(active: boolean): void {
    this.controller?.setAppearancePreview(active);
  }

  onResize(): void {
    this.controller?.resize();
  }

  ngOnDestroy(): void {
    this.disposed = true;
    this.controller?.dispose();
    this.controller = null;
  }

  private async mountScene(canvas: HTMLCanvasElement): Promise<void> {
    this.mounting = true;
    try {
      const mount = await this.loadMounter();
      const controller = await mount({
        canvas,
        tier: this.quality.tier(),
        reducedMotion: this.quality.reducedMotion(),
        appearance: this.appearance.appearance(),
        sync: this.sync,
        onContextLost: () => this.sceneState.set('failed'),
      });
      if (this.disposed) {
        controller.dispose();
        return;
      }
      this.controller = controller;
      controller.setAppearance(this.appearance.appearance());
      this.sceneState.set('ready');
      this.sync.connect(DEFAULT_WORLD_MAP_ID);
    } catch {
      this.sceneState.set('failed');
    } finally {
      this.mounting = false;
    }
  }
}
