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
import { type CharacterBodyModel, DEFAULT_WORLD_MAP_ID } from '@covenant/shared';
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
  HudVitalsSnapshot,
} from '../../shared/sandbox-hud/sandbox-hud.models';
import { WorldSyncStore, type WorldSyncStatus } from './services/world-sync.store';

const SYNC_STATUS_LABELS: Record<WorldSyncStatus, string> = {
  idle: 'Sincronização inativa',
  connecting: 'Conectando ao mundo…',
  online: 'Sincronizado',
  offline: 'Offline · modo solo',
  unauthenticated: 'Sessão expirada · modo solo',
};

const DEFAULT_SANDBOX_VITALS: HudVitalsSnapshot = {
  hpCurrent: 160,
  hpMax: 160,
  staminaCurrent: 120,
  staminaMax: 120,
  manaCurrent: 90,
  manaMax: 90,
  hungerCurrent: 100,
  thirstCurrent: 100,
  fatigueCurrent: 0,
  carryCapacityKg: 45,
};

@Component({
  selector: 'cov-world-sandbox-page',
  imports: [SandboxHudComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WorldSyncStore],
  templateUrl: './world-sandbox-page.component.html',
  styleUrl: './world-sandbox-page.component.scss',
  host: { '(window:resize)': 'onResize()' },
})
export class WorldSandboxPageComponent implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly auth = inject(AuthStore);
  private readonly roster = inject(ActiveCharacterStore);
  private readonly quality = inject(QualityStore);
  private readonly loadMounter = inject(WORLD_SANDBOX_MOUNTER);
  readonly sync = inject(WorldSyncStore);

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

  readonly bodyModel = computed<CharacterBodyModel>(
    () => this.roster.activeCharacter()?.appearance.bodyModel ?? 'male',
  );

  readonly hudCharacterName = computed(
    () => this.roster.activeCharacter()?.name ?? this.auth.account()?.username ?? 'Viajante Livre',
  );

  readonly hudVitals = computed<HudVitalsSnapshot>(() => {
    const vitals = this.roster.activeCharacter()?.vitals;
    if (!vitals) {
      return DEFAULT_SANDBOX_VITALS;
    }
    return {
      hpCurrent: vitals.hpCurrent,
      hpMax: vitals.hpMax,
      staminaCurrent: vitals.staminaCurrent,
      staminaMax: vitals.staminaMax,
      manaCurrent: vitals.manaCurrent,
      manaMax: vitals.manaMax,
      hungerCurrent: vitals.hungerCurrent,
      thirstCurrent: vitals.thirstCurrent,
      fatigueCurrent: vitals.fatigueCurrent,
      carryCapacityKg: vitals.carryCapacityKg,
    };
  });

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
        title: `Mapa ativo: ${DEFAULT_WORLD_MAP_ID}`,
        summary: `Estado da rede: ${this.syncLabel()}. Use WASD para caminhar pela ilha de testes.`,
        recordedAt: 'Agora',
      },
    ];
    if (active) {
      entries.unshift({
        id: 'active-char',
        title: `${active.name} · ${active.originLabel}`,
        summary: `Região inicial: ${active.startingRegionName}. Capacidade de carga: ${active.vitals.carryCapacityKg} kg.`,
        recordedAt: 'Ficha ativa',
      });
    }
    const slotIdx = this.lastActivatedSlot();
    if (slotIdx !== null) {
      const slotItem = this.hudItems()[slotIdx];
      entries.unshift({
        id: `slot-${slotIdx}`,
        title: `Atalho ${slotIdx + 1}`,
        summary: slotItem ? `Item selecionado: ${slotItem.name}.` : 'Slot da hotbar vazio.',
        recordedAt: 'Ação local',
      });
    }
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
    effect(() => this.controller?.setBodyModel(this.bodyModel()));
  }

  onHotbarSlotActivated(slotIndex: number): void {
    this.lastActivatedSlot.set(slotIndex);
  }

  onResetCamera(): void {
    this.controller?.resetCamera();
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
        bodyModel: this.bodyModel(),
        sync: this.sync,
        onContextLost: () => this.sceneState.set('failed'),
      });
      if (this.disposed) {
        controller.dispose();
        return;
      }
      this.controller = controller;
      controller.setBodyModel(this.bodyModel());
      this.sceneState.set('ready');
      this.sync.connect(DEFAULT_WORLD_MAP_ID);
    } catch {
      this.sceneState.set('failed');
    } finally {
      this.mounting = false;
    }
  }
}
