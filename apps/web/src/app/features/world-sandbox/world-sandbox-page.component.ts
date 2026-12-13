import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EnvironmentInjector,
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
import { WorldPerfStore } from '../../core/stores/world-perf.store';
import { WorldSessionStore } from '../../core/stores/world-session.store';
import { SandboxHudComponent } from '../../shared/sandbox-hud/sandbox-hud.component';
import type {
  HudInventoryItem,
  HudJournalEntry,
} from '../../shared/sandbox-hud/sandbox-hud.models';
import {
  type LiveStamina,
  SYNC_STATUS_LABELS,
  toHudVitals,
  withLiveStamina,
  worldJournalEntries,
} from './world-sandbox-hud.mappers';
import { WorldAtlasMapLauncherComponent } from './atlas-map/world-atlas-map-launcher.component';
import { WorldPerfHudComponent } from './perf-hud/world-perf-hud.component';
import { WorldSyncStore } from './services/world-sync.store';
import { WorldTouchInputStore } from './services/world-touch-input.store';
import { WorldSessionControlsComponent } from './session-controls/world-session-controls.component';
import { WorldTouchControlsComponent } from './touch-controls/world-touch-controls.component';

@Component({
  selector: 'cov-world-sandbox-page',
  imports: [
    SandboxHudComponent,
    WorldAtlasMapLauncherComponent,
    WorldPerfHudComponent,
    WorldSessionControlsComponent,
    WorldTouchControlsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WorldSyncStore, WorldTouchInputStore],
  templateUrl: './world-sandbox-page.component.html',
  styleUrl: './world-sandbox-page.component.scss',
  host: {
    '(window:resize)': 'onResize()',
  },
})
export class WorldSandboxPageComponent implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly auth = inject(AuthStore);
  private readonly roster = inject(ActiveCharacterStore);
  private readonly quality = inject(QualityStore);
  private readonly perf = inject(WorldPerfStore);
  private readonly loadMounter = inject(WORLD_SANDBOX_MOUNTER);
  private readonly session = inject(WorldSessionStore);
  readonly sync = inject(WorldSyncStore);
  private readonly touchInput = inject(WorldTouchInputStore);
  readonly mapLayout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('worldCanvas');
  private controller: WorldSandboxSceneController | null = null;
  private mounting = false;
  private disposed = false;

  readonly sceneState = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly lastActivatedSlot = signal<number | null>(null);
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

  private readonly baseVitals = computed(() => toHudVitals(this.roster.activeCharacter()?.vitals));
  private readonly liveStamina = signal<LiveStamina | null>(null);
  readonly hudVitals = computed(() => withLiveStamina(this.baseVitals(), this.liveStamina()));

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

  readonly hudJournal = computed<readonly HudJournalEntry[]>(() =>
    worldJournalEntries({
      active: this.roster.activeCharacter(),
      mapName: this.mapLayout.displayName,
      syncLabel: this.syncLabel(),
      restoredPosition: this.sync.restoredPosition(),
      slotIndex: this.lastActivatedSlot(),
      items: this.hudItems(),
    }),
  );

  private readonly suspension = effect(
    () => {
      const suspended = this.session.phase() !== 'playing';
      if (this.sceneState() === 'ready') this.controller?.setSuspended(suspended);
    },
    { injector: inject(EnvironmentInjector), manualCleanup: true },
  );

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
      const max = this.baseVitals().staminaMax;
      this.controller?.setStaminaMax(max);
    });
  }

  onHotbarSlotActivated(slotIndex: number): void {
    this.lastActivatedSlot.set(slotIndex);
  }

  readonly locatePlayer = () => this.controller?.localPosition() ?? null;

  onResetCamera(): void {
    this.controller?.resetCamera();
  }

  onResize(): void {
    this.controller?.resize();
  }

  ngOnDestroy(): void {
    this.disposed = true;
    this.perf.detachWorld();
    this.suspension.destroy();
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
        staminaMax: this.baseVitals().staminaMax,
        onStaminaChange: (current, max) => this.liveStamina.set({ current, max }),
      });
      if (this.disposed) {
        controller.dispose();
        return;
      }
      this.controller = controller;
      controller.setLook(this.look());
      if (controller.readPerfSnapshot) {
        const readSnapshot = controller.readPerfSnapshot;
        this.perf.attachWorld({
          read: readSnapshot,
          reset: () => controller.resetPerfSession?.(),
        });
      }
      this.sceneState.set('ready');
      this.sync.connect(this.mapLayout.mapId);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldSandbox] Falha ao montar cena 3D (${reason}).`);
      this.sceneState.set('failed');
    } finally {
      this.mounting = false;
    }
  }
}
