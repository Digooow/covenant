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
  toActiveCharacterSync,
  toHudVitals,
  withLiveStamina,
  worldJournalEntries,
} from './world-sandbox-hud.mappers';
import { injectHudInventoryItems } from './world-sandbox-hud-inventory';
import { createWorldLoadingState, mountWorldSandboxController } from './world-sandbox-mount.util';
import { worldSceneReaders } from './world-scene-readers';
import { WorldPerfHudComponent } from './perf-hud/world-perf-hud.component';
import { WorldCompassComponent } from './compass/world-compass.component';
import { WorldCreatorToolsComponent } from './free-flight/world-creator-tools.component';
import { WORLD_LOADING_COMPONENTS } from './loading-screen/world-load-failure.component';
import { WorldSyncStore } from './services/world-sync.store';
import { WorldTouchInputStore } from './services/world-touch-input.store';
import { WorldSessionControlsComponent } from './session-controls/world-session-controls.component';
import { WorldTouchControlsComponent } from './touch-controls/world-touch-controls.component';

@Component({
  selector: 'cov-world-sandbox-page',
  imports: [
    SandboxHudComponent,
    WorldCompassComponent,
    WorldCreatorToolsComponent,
    ...WORLD_LOADING_COMPONENTS,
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
  /** Signal: os effects de look/stamina/movimento rodam de novo quando a montagem termina. */
  private readonly controllerSignal = signal<WorldSandboxSceneController | null>(null);
  private mountedTier: HardwareTier | null = null;
  /** Signal: o effect de tier roda de novo ao fim da montagem e pega a troca feita durante ela. */
  private readonly mounting = signal(false);
  private disposed = false;

  readonly sceneState = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly webgl2Ready = () => !this.isBrowser || this.quality.profile().webgl2Supported;
  /** Tela de carregamento com o progresso real; sem WebGL2 mostra o motivo em vez de 0% para sempre. */
  readonly loading = createWorldLoadingState(this.sceneState, this.webgl2Ready);
  readonly lastActivatedSlot = signal<number | null>(null);
  readonly canUseWebGl = computed(
    () => this.isBrowser && this.webgl2Ready() && this.sceneState() !== 'failed',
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
  readonly hudItems = injectHudInventoryItems();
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

  private readonly suspension = effect(() => this.applySuspension(), {
    injector: inject(EnvironmentInjector),
    manualCleanup: true,
  });

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) untracked(() => this.roster.ensureLoaded());
    });
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement;
      if (canvas && this.canUseWebGl() && !untracked(this.controllerSignal) && !this.mounting()) {
        untracked(() => void this.mountScene(canvas));
      }
    });
    effect(() => this.controllerSignal()?.setReducedMotion(this.quality.reducedMotion()));
    effect(() => this.syncLook());
    effect(() => this.controllerSignal()?.setStaminaMax(this.baseVitals().staminaMax));
    effect(() => {
      const nextTier = this.quality.tier();
      const mounted = untracked(this.controllerSignal);
      if (this.mounting() || !mounted || this.disposed || nextTier === this.mountedTier) return;
      const canvas = untracked(() => this.canvasRef()?.nativeElement);
      untracked(() => {
        this.resetSceneController();
        if (canvas && this.canUseWebGl()) void this.mountScene(canvas);
      });
    });
  }

  onHotbarSlotActivated = (slotIndex: number): void => this.lastActivatedSlot.set(slotIndex);
  readonly scene = worldSceneReaders(this.controllerSignal);

  ngOnDestroy(): void {
    this.disposed = true;
    this.suspension.destroy();
    this.resetSceneController();
  }

  private syncLook(): void {
    const charSync = toActiveCharacterSync(this.roster.activeCharacter());
    this.controllerSignal()?.setLook(this.look());
    if (charSync) this.sync.syncAppearance(charSync.id, charSync.lookKey);
  }
  private applySuspension(): void {
    if (this.sceneState() === 'ready')
      this.controllerSignal()?.setSuspended(this.session.phase() !== 'playing');
  }

  private resetSceneController(): void {
    this.perf.detachWorld();
    untracked(this.controllerSignal)?.dispose();
    this.controllerSignal.set(null);
    this.mountedTier = null;
  }

  private handleContextLost(): void {
    this.resetSceneController();
    this.loading.fail('context');
  }

  private readonly onMounted = (controller: WorldSandboxSceneController, tier: HardwareTier) => {
    this.mountedTier = tier;
    this.controllerSignal.set(controller);
  };

  private async mountScene(canvas: HTMLCanvasElement): Promise<void> {
    this.mounting.set(true);
    try {
      await mountWorldSandboxController({
        canvas,
        loadMounter: this.loadMounter,
        mapId: this.mapLayout.mapId,
        touchInput: this.touchInput,
        freeFlight: this.creatorTools()?.flight,
        tier: this.quality.tier(),
        coarsePointer: this.quality.coarsePointer(),
        readReducedMotion: this.quality.reducedMotion,
        readLook: this.look,
        readStaminaMax: () => this.baseVitals().staminaMax,
        readSuspended: () => this.session.phase() !== 'playing',
        readCharSync: () => toActiveCharacterSync(this.roster.activeCharacter()),
        sync: this.sync,
        perf: this.perf,
        isDisposed: () => this.disposed,
        onContextLost: () => this.handleContextLost(),
        onAutoDowngrade: () => this.quality.downgradeAutoTier(),
        onStaminaChange: (current, max) => this.liveStamina.set({ current, max }),
        onMounted: this.onMounted,
        loading: this.loading,
      });
    } finally {
      this.mounting.set(false);
    }
  }
}
