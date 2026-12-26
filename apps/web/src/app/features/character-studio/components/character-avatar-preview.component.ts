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
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type CharacterAppearance,
  type CharacterOriginKey,
  getCharacterBodyModelMeta,
  getCharacterOriginByKey,
} from '@covenant/shared';
import {
  CHARACTER_HOLOGRAM_MOUNTER,
  type CharacterHologramMediaState,
  type CharacterHologramSceneController,
} from '../../../core/engine-ports/avatar-stage.port';
import { hasGraphicsSupport } from '../../../core/engine-ports/babylon-backend.util';
import { QualityStore } from '../../../core/stores/quality.store';

@Component({
  selector: 'cov-character-avatar-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './character-avatar-preview.component.html',
  styleUrl: './character-avatar-preview.component.scss',
})
export class CharacterAvatarPreviewComponent implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly quality = inject(QualityStore);
  private readonly loadSceneMounter = inject(CHARACTER_HOLOGRAM_MOUNTER);

  readonly appearance = input.required<CharacterAppearance>();
  readonly displayName = input<string>('Viajante');
  readonly originKey = input<CharacterOriginKey>('settler');
  readonly archetypeLabel = input<string>('Viajante Livre');
  readonly compact = input<boolean>(false);
  readonly fullscreen = input<boolean>(false);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('glCanvas');
  readonly autoRotate = signal(true);
  readonly webglLost = signal(false);
  readonly initFailed = signal(false);
  readonly mediaState = signal<CharacterHologramMediaState>({
    kind: 'loading',
    animations: [],
    activeAnimationIndex: -1,
  });

  private readonly controllerSignal = signal<CharacterHologramSceneController | null>(null);
  /** Signal para o effect de montagem rodar de novo quando uma montagem termina. */
  private readonly mounting = signal(false);
  private disposed = false;

  readonly bodyModel = computed(() => this.appearance().bodyModel ?? 'male');
  readonly bodyMeta = computed(() => getCharacterBodyModelMeta(this.bodyModel()));
  readonly origin = computed(() => getCharacterOriginByKey(this.originKey()));
  readonly resolvedName = computed(() => this.displayName().trim() || 'Viajante Sem Classe');

  readonly visibleClips = computed(() => {
    const clips = this.mediaState().animations;
    if (clips.length <= 5) return clips;
    const preferred = ['idle', 'walk', 'run', 'wave', 'sword'];
    const picked = clips.filter((clip) =>
      preferred.some((hint) => clip.label.toLowerCase().includes(hint)),
    );
    return picked.length >= 2 ? picked.slice(0, 5) : clips.slice(0, 5);
  });

  readonly canUseWebGl = computed(
    () =>
      this.isBrowser &&
      this.quality.tier() !== 'lite' &&
      hasGraphicsSupport(this.quality.profile().webgl2Supported) &&
      !this.webglLost() &&
      !this.initFailed(),
  );

  readonly renderModeLabel = computed(() => {
    if (this.webglLost()) return 'Holograma 2D · Fallback';
    if (this.quality.tier() === 'lite' || !this.canUseWebGl()) return 'Holograma 2D · LITE';
    const suffix = this.quality.tier() === 'ultra' ? 'ULTRA' : 'EQUIL.';
    const kind = this.mediaState().kind;
    if (kind === 'loading') return 'Carregando 3D...';
    if (kind === 'glb-animated') return `Holograma 3D · ${suffix}`;
    return `Modelo 3D · ${suffix}`;
  });

  constructor() {
    effect(() => {
      const useGl = this.canUseWebGl();
      const canvas = this.canvasRef()?.nativeElement;
      if (!useGl || !canvas) {
        untracked(() => this.disposeController());
        return;
      }
      if (!untracked(() => this.controllerSignal()) && !this.mounting()) {
        untracked(() => void this.mountScene(canvas));
      }
    });

    effect(() => {
      const ctrl = this.controllerSignal();
      const look = this.appearance();
      if (ctrl) ctrl.setLook(look);
    });

    effect(() => {
      const ctrl = this.controllerSignal();
      const originKey = this.originKey();
      if (ctrl) ctrl.setOriginKey(originKey);
    });

    effect(() => {
      const ctrl = this.controllerSignal();
      const rotate = this.autoRotate();
      const reduced = this.quality.reducedMotion();
      if (ctrl) {
        ctrl.setAutoRotate(rotate);
        ctrl.setReducedMotion(reduced);
      }
    });
  }

  onNudge(delta: number): void {
    this.controllerSignal()?.nudgeOrbit(delta);
  }

  onToggleAutoRotate(): void {
    this.autoRotate.update((prev) => !prev);
  }

  onResetCamera(): void {
    this.controllerSignal()?.resetCamera();
  }

  onSelectAnimation(index: number): void {
    this.mediaState.update((prev) => ({ ...prev, activeAnimationIndex: index }));
    this.controllerSignal()?.selectAnimation(index);
  }

  ngOnDestroy(): void {
    this.disposed = true;
    this.disposeController();
  }

  private async mountScene(canvas: HTMLCanvasElement): Promise<void> {
    this.mounting.set(true);
    try {
      const mount = await this.loadSceneMounter();
      // O canvas pode ter sido recriado durante o await; montar no antigo deixaria
      // a cena num elemento fora do DOM e o novo canvas vazio.
      if (this.disposed || !this.canUseWebGl() || this.canvasRef()?.nativeElement !== canvas) {
        return;
      }
      const mounted = await mount({
        canvas,
        tier: this.quality.tier(),
        reducedMotion: this.quality.reducedMotion(),
        autoRotate: this.autoRotate(),
        look: this.appearance(),
        originKey: this.originKey(),
        stageStyle: this.fullscreen() ? 'pavilion' : 'hologram',
        onAutoRotateChange: (next) => {
          if (!this.disposed) this.autoRotate.set(next);
        },
        onMediaStateChange: (next) => {
          if (!this.disposed) this.mediaState.set(next);
        },
        onContextLost: () => {
          if (this.disposed) return;
          this.disposeController();
          this.webglLost.set(true);
        },
        onLowFps: () => {
          if (!this.disposed) this.quality.downgradeAutoTier();
        },
      });
      if (this.disposed || !this.canUseWebGl() || this.canvasRef()?.nativeElement !== canvas) {
        mounted.dispose();
        return;
      }
      this.controllerSignal.set(mounted);
    } catch {
      this.initFailed.set(true);
    } finally {
      this.mounting.set(false);
    }
  }

  private disposeController(): void {
    const ctrl = this.controllerSignal();
    if (ctrl) {
      ctrl.dispose();
      this.controllerSignal.set(null);
    }
  }
}
