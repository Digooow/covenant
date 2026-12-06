import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { AuthStore } from '../../core/stores/auth.store';
import { QualityStore } from '../../core/stores/quality.store';
import {
  type ScenarioDefinition,
  ScenarioStore,
  resolveLockedRouteScenarioId,
  resolveRouteScenarioId,
} from '../../core/stores/scenario.store';

const DEFAULT_VIEWPORT_WIDTH_PX = 1280;
const DEFAULT_VIEWPORT_HEIGHT_PX = 720;
const COMPACT_MAX_DEVICE_PX = 1280;

interface ViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

@Component({
  selector: 'cov-cenarios-backdrop',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cenarios-fundo" [class.is-modal-dimmed]="hasOverlayModal()" aria-hidden="true">
      @for (item of scenarioStore.concreteScenarios; track item.id) {
        <img
          [attr.src]="resolveSrc(item)"
          [attr.data-cenario-id]="item.id"
          [attr.fetchpriority]="item.id === effectiveScenarioId() ? 'high' : 'low'"
          alt=""
          class="cenario-imagem"
          [class.is-active]="item.id === effectiveScenarioId()"
          decoding="async"
        />
      }
      <div class="cenario-vinheta"></div>
    </div>
  `,
})
export class CenariosBackdropComponent implements OnDestroy {
  readonly scenarioStore = inject(ScenarioStore);
  private readonly quality = inject(QualityStore);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly viewport = signal<ViewportMetrics>(this.readViewport());
  private readonly currentUrl = signal(this.router.url);

  readonly hasOverlayModal = computed(
    () => this.auth.securityModalOpen() || this.auth.visitorPrompt() !== null,
  );

  readonly effectiveScenarioId = computed(() => {
    const lockedScenario = resolveLockedRouteScenarioId(this.currentUrl());
    if (lockedScenario) {
      return lockedScenario;
    }
    const selected = this.scenarioStore.activeScenario();
    if (selected !== 'contextual') {
      return selected;
    }
    if (this.auth.securityModalOpen()) {
      return 'crepusculo';
    }
    return resolveRouteScenarioId(this.currentUrl());
  });

  private readonly variant = computed<'portrait' | 'compact' | 'full'>(() => {
    const { width, height, pixelRatio } = this.viewport();
    if (height > width) {
      return 'portrait';
    }
    const deviceWidth = width * pixelRatio;
    return this.quality.tier() === 'lite' || deviceWidth <= COMPACT_MAX_DEVICE_PX
      ? 'compact'
      : 'full';
  });

  private readonly onResize = () => {
    this.viewport.set(this.readViewport());
  };

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
      });

    if (this.isBrowser) {
      globalThis.addEventListener('resize', this.onResize, { passive: true });
    }
  }

  resolveSrc(item: ScenarioDefinition): string | null {
    const isActive = item.id === this.effectiveScenarioId();
    const shouldAttach =
      isActive || this.quality.tier() === 'ultra' || this.scenarioStore.keepInactiveAttached();
    if (!shouldAttach) {
      return null;
    }
    const variant = this.variant();
    if (variant === 'portrait') {
      return item.portraitSrc;
    }
    return variant === 'compact' ? item.compactSrc : item.desktopSrc;
  }

  ngOnDestroy(): void {
    if (this.isBrowser) {
      globalThis.removeEventListener('resize', this.onResize);
    }
  }

  private readViewport(): ViewportMetrics {
    if (!this.isBrowser) {
      return {
        width: DEFAULT_VIEWPORT_WIDTH_PX,
        height: DEFAULT_VIEWPORT_HEIGHT_PX,
        pixelRatio: 1,
      };
    }
    return {
      width: globalThis.innerWidth,
      height: globalThis.innerHeight,
      pixelRatio: globalThis.devicePixelRatio || 1,
    };
  }
}
