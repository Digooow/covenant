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
  type HardwareTier,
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
import {
  type LiveStamina,
  SYNC_STATUS_LABELS,
  attachSandboxPerf,
  toHudInventoryItems,
  toHudVitals,
  withLiveStamina,
  worldJournalEntries,
} from './world-sandbox-hud.mappers';
import { WorldPerfHudComponent } from './perf-hud/world-perf-hud.component';
import { WorldCreatorToolsComponent } from './free-flight/world-creator-tools.component';
import { WorldSyncStore } from './services/world-sync.store';
import { WorldTouchInputStore } from './services/world-touch-input.store';
import { WorldSessionControlsComponent } from './session-controls/world-session-controls.component';
import { WorldTouchControlsComponent } from './touch-controls/world-touch-controls.component';

@Component({
  selector: 'cov-world-sandbox-page',
  imports: [
    SandboxHudComponent,
    WorldCreatorToolsComponent,
    WorldPerfHudComponent,
    WorldSessionControlsComponent,
    WorldTouchControlsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WorldSyncStore, WorldTouchInputStore],
  templateUrl: './world-sandbox-page.component.html',
  styleUrl: './world-sandbox-page.component.scss',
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
  private readonly creatorTools = viewChild(WorldCreatorToolsComponent);
  private controller: WorldSandboxSceneController | null = null;
  private mountedTier: HardwareTier | null = null;
  /** Signal: o effect de tier roda de novo ao fim da montagem e pega a troca feita durante ela. */
  private readonly mounting = signal(false);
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
  readonly hudItems = computed(() =>
    toHudInventoryItems(this.roster.activeCharacter()?.starterKit),
  );
  readonly hudJournal = computed(() =>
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
      if (this.auth.isAuthenticated()) untracked(() => this.roster.ensureLoaded());
    });
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement;
      if (!canvas || !this.canUseWebGl() || this.controller || this.mounting()) return;
      untracked(() => void this.mountScene(canvas));
    });
    effect(() => this.controller?.setReducedMotion(this.quality.reducedMotion()));
    effect(() => this.controller?.setLook(this.look()));
    effect(() => this.controller?.setStaminaMax(this.baseVitals().staminaMax));
    effect(() => {
      const nextTier = this.quality.tier();
      if (this.mounting() || !this.controller || this.disposed || nextTier === this.mountedTier)
        return;
      const canvas = untracked(() => this.canvasRef()?.nativeElement);
      untracked(() => {
        this.resetSceneController();
        if (canvas && this.canUseWebGl()) void this.mountScene(canvas);
      });
    });
  }

  onHotbarSlotActivated = (slotIndex: number): void => this.lastActivatedSlot.set(slotIndex);
  readonly locatePlayer = () => this.controller?.localFeet?.() ?? null;
  onResetCamera = (): void => this.controller?.resetCamera();
  onResize = (): void => this.controller?.resize();

  ngOnDestroy(): void {
    this.disposed = true;
    this.suspension.destroy();
    this.resetSceneController();
  }

  private resetSceneController(): void {
    this.perf.detachWorld();
    this.controller?.dispose();
    this.controller = null;
    this.mountedTier = null;
  }

  private handleContextLost(): void {
    this.resetSceneController();
    this.sceneState.set('failed');
  }

  private async mountScene(canvas: HTMLCanvasElement): Promise<void> {
    this.mounting.set(true);
    try {
      const mount = await this.loadMounter();
      if (this.disposed) return;
      const tier = this.quality.tier();
      const controller = await mount({
        canvas,
        mapId: this.mapLayout.mapId,
        touchInput: this.touchInput,
        freeFlight: this.creatorTools()?.flight,
        tier,
        coarsePointer: this.quality.coarsePointer(),
        reducedMotion: this.quality.reducedMotion(),
        look: this.look(),
        sync: this.sync,
        onContextLost: () => this.handleContextLost(),
        onAutoDowngrade: () => this.quality.downgradeAutoTier(),
        staminaMax: this.baseVitals().staminaMax,
        onStaminaChange: (current, max) => this.liveStamina.set({ current, max }),
      });
      if (this.disposed) {
        controller.dispose();
        return;
      }
      this.controller = controller;
      this.mountedTier = tier;
      controller.setReducedMotion(this.quality.reducedMotion());
      controller.setLook(this.look());
      controller.setStaminaMax(this.baseVitals().staminaMax);
      attachSandboxPerf(this.perf, controller);
      this.sceneState.set('ready');
      controller.setSuspended(this.session.phase() !== 'playing');
      this.sync.connect(this.mapLayout.mapId);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldSandbox] Falha ao montar cena 3D (${reason}).`);
      this.sceneState.set('failed');
    } finally {
      this.mounting.set(false);
    }
  }
}
