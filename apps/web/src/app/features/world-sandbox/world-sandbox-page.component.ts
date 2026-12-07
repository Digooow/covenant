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
import {
  DEFAULT_CHARACTER_KIT_LOOK,
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
} from '@covenant/shared';
import {
  WORLD_SANDBOX_MOUNTER,
  type WorldSandboxSceneController,
} from '../../core/engine-ports/world-sandbox.port';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { AuthStore } from '../../core/stores/auth.store';
import { QualityStore } from '../../core/stores/quality.store';
import { SandboxHudComponent } from '../../shared/sandbox-hud/sandbox-hud.component';
import type {
  HudInventoryItem,
  HudJournalEntry,
} from '../../shared/sandbox-hud/sandbox-hud.models';
import {
  activeCharacterJournalEntry,
  hotbarJournalEntry,
  toHudVitals,
} from './world-sandbox-hud.mappers';
import { isTypingTarget } from './services/chibi-keyboard-input';
import { WorldSyncStore, type WorldSyncStatus } from './services/world-sync.store';
import { WorldTouchInputStore } from './services/world-touch-input.store';
import { WorldTouchControlsComponent } from './touch-controls/world-touch-controls.component';

const CAMERA_LOCK_KEY = 'KeyC';

const SYNC_STATUS_LABELS: Record<WorldSyncStatus, string> = {
  idle: 'Sincronização inativa',
  connecting: 'Conectando ao mundo…',
  online: 'Sincronizado',
  offline: 'Offline · modo solo',
  unauthenticated: 'Sessão expirada · modo solo',
};

@Component({
  selector: 'cov-world-sandbox-page',
  imports: [SandboxHudComponent, WorldTouchControlsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WorldSyncStore, WorldTouchInputStore],
  templateUrl: './world-sandbox-page.component.html',
  styleUrl: './world-sandbox-page.component.scss',
  host: {
    '(window:resize)': 'onResize()',
    '(window:keydown)': 'onKeydown($event)',
  },
})
export class WorldSandboxPageComponent implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly auth = inject(AuthStore);
  private readonly roster = inject(ActiveCharacterStore);
  private readonly quality = inject(QualityStore);
  private readonly loadMounter = inject(WORLD_SANDBOX_MOUNTER);
  readonly sync = inject(WorldSyncStore);
  private readonly touchInput = inject(WorldTouchInputStore);
  readonly mapLayout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('worldCanvas');
  private controller: WorldSandboxSceneController | null = null;
  private mounting = false;
  private disposed = false;

  readonly sceneState = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly lastActivatedSlot = signal<number | null>(null);
  readonly cameraLocked = signal(true);
  readonly canUseWebGl = computed(
    () =>
      this.isBrowser && this.quality.profile().webgl2Supported && this.sceneState() !== 'failed',
  );
  readonly syncLabel = computed(() => SYNC_STATUS_LABELS[this.sync.status()]);
  readonly syncOnline = computed(() => this.sync.status() === 'online');

  readonly look = computed(
    () => this.roster.activeCharacter()?.appearance ?? DEFAULT_CHARACTER_KIT_LOOK,
  );

  readonly hudCharacterName = computed(
    () => this.roster.activeCharacter()?.name ?? this.auth.account()?.username ?? 'Viajante Livre',
  );

  readonly hudVitals = computed(() => toHudVitals(this.roster.activeCharacter()?.vitals));

  readonly hudItems = computed<readonly HudInventoryItem[]>(() => {
    const kit = this.roster.activeCharacter()?.starterKit ?? [];
    return kit.map((item) => ({
      key: item.key,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      weightKg: item.weightKg,
    }));
  });

  readonly hudJournal = computed<readonly HudJournalEntry[]>(() => {
    const active = this.roster.activeCharacter();
    const entries: HudJournalEntry[] = [
      {
        id: 'world-map',
        title: `Mapa ativo: ${this.mapLayout.displayName}`,
        summary: `Estado da rede: ${this.syncLabel()}. ${
          this.sync.restoredPosition()
            ? 'Você voltou ao ponto onde parou.'
            : 'Você chegou pela praça central.'
        } Use WASD ou o direcional de toque para explorar.`,
        recordedAt: 'Agora',
      },
    ];
    if (active) entries.unshift(activeCharacterJournalEntry(active));
    const slotIdx = this.lastActivatedSlot();
    if (slotIdx !== null) entries.unshift(hotbarJournalEntry(slotIdx, this.hudItems()[slotIdx]));
    return entries;
  });

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) {
        untracked(() => this.roster.ensureLoaded());
      }
    });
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
      const look = this.look();
      this.controller?.setLook(look);
    });
    effect(() => {
      const locked = this.cameraLocked();
      this.controller?.setCameraLocked(locked);
    });
  }

  onHotbarSlotActivated(slotIndex: number): void {
    this.lastActivatedSlot.set(slotIndex);
  }

  onResetCamera(): void {
    this.controller?.resetCamera();
  }

  onToggleCameraLock(): void {
    this.cameraLocked.update((locked) => !locked);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.code !== CAMERA_LOCK_KEY || event.repeat || isTypingTarget(event.target)) return;
    this.onToggleCameraLock();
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
        mapId: this.mapLayout.mapId,
        touchInput: this.touchInput,
        tier: this.quality.tier(),
        coarsePointer: this.quality.coarsePointer(),
        reducedMotion: this.quality.reducedMotion(),
        look: this.look(),
        sync: this.sync,
        onContextLost: () => this.sceneState.set('failed'),
      });
      if (this.disposed) {
        controller.dispose();
        return;
      }
      this.controller = controller;
      controller.setLook(this.look());
      controller.setCameraLocked(this.cameraLocked());
      this.sceneState.set('ready');
      this.sync.connect(this.mapLayout.mapId);
    } catch {
      this.sceneState.set('failed');
    } finally {
      this.mounting = false;
    }
  }
}
